// bundle.js
// Collaboration without a server. A bundle is one zip file holding a
// document's version graph, its snapshots, and its tasks and threads. Two
// people collaborate by exchanging bundles over any channel they already
// trust: AirDrop, email, a USB stick, or a shared folder. Nothing in this
// design phones home, requires an account, or stores content off the
// machines of the people involved. Import is additive only, so a bundle can
// never delete or rewrite history it did not create.

import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import zlib from 'node:zlib';
import { Store, sha256, MAX_DOCUMENT_BYTES } from './store.js';

const FORMAT = 'docuherence-bundle-1';

// Bundles come from other machines, and the automatic pull imports any it
// finds in the shared folder. A bundle's document id becomes a folder name and
// its fingerprints become file names, so both are validated before use. A
// separator or parent reference in either would let the bundle write outside
// the workspace.
const DOC_ID = /^[A-Za-z0-9_-]{1,64}$/;
const FINGERPRINT = /^[a-f0-9]{64}$/;

// Sizes are read from the zip directory before anything is unpacked, so an
// entry built to expand enormously is refused without being expanded. The
// history files are small in practice; a document holds the most.
const MAX_HISTORY_BYTES = 64 * 1024 * 1024;
const MAX_BUNDLE_BYTES = 4 * 1024 * 1024 * 1024;

export function refuseOversized(zip) {
  let total = 0;
  for (const entry of zip.getEntries()) {
    const size = entry.header.size;
    total += size;
    const limit = entry.entryName.startsWith('objects/') ? MAX_DOCUMENT_BYTES : MAX_HISTORY_BYTES;
    if (size > limit || total > MAX_BUNDLE_BYTES) {
      throw new Error('This bundle is larger than any document this program accepts');
    }
  }
}

function readBundle(bundlePath) {
  const zip = new AdmZip(bundlePath);
  refuseOversized(zip);
  const manifest = JSON.parse(zip.readAsText('manifest.json'));
  if (manifest.format !== FORMAT) throw new Error('This file is not a Docuherence bundle');
  const commits = JSON.parse(zip.readAsText('commits.json'));
  refuseUnsafe(manifest, commits);
  return { zip, manifest, commits };
}

function refuseUnsafe(manifest, commits) {
  if (!DOC_ID.test(String(manifest.docId || ''))) {
    throw new Error('This bundle names its document in a way that is not allowed');
  }
  for (const c of Object.values(commits || {})) {
    if (!FINGERPRINT.test(String(c && c.blob || ''))) {
      throw new Error('This bundle refers to its versions in a way that is not allowed');
    }
  }
}

// Packs every commit and snapshot of one document into a portable file.
export function exportBundle(workspace, docId, outPath, { author } = {}) {
  const store = workspace.store(docId);
  const commits = store.commits();
  const refs = store.refs();
  const meta = store.meta();
  const zip = new AdmZip();
  const manifest = {
    format: FORMAT,
    docId,
    title: meta.title,
    author: author || workspace.config().author || 'unknown',
    exported: Date.now(),
    branches: refs.branches,
    extras: store.extras(),
  };
  zip.addFile('manifest.json', Buffer.from(JSON.stringify(manifest, null, 1)));
  zip.addFile('commits.json', Buffer.from(JSON.stringify(commits, null, 1)));
  const blobs = new Set(Object.values(commits).map(c => c.blob));
  for (const blob of blobs) {
    zip.addFile(`objects/${blob}.gz`, fs.readFileSync(store.objectPath(blob)));
  }
  zip.writeZip(outPath);
  return outPath;
}

// Reads a bundle without importing it, so the interface can show the person
// what they are about to accept before anything touches their workspace.
export function inspectBundle(bundlePath) {
  const { manifest, commits } = readBundle(bundlePath);
  return { manifest, commitCount: Object.keys(commits).length };
}

// Imports a bundle. If the document already exists locally, the incoming
// history is absorbed and foreign branches appear beside local ones, ready
// to compare and merge. If it does not exist, a new repository is created.
export function importBundle(workspace, bundlePath) {
  const { zip, manifest, commits } = readBundle(bundlePath);

  const repoDir = path.join(workspace.root, 'repos', manifest.docId);
  let store;
  let created = false;
  if (fs.existsSync(path.join(repoDir, 'meta.json'))) {
    store = new Store(repoDir);
  } else {
    store = Store.init(repoDir, { title: manifest.title, created: Date.now() });
    created = true;
  }

  for (const entry of zip.getEntries()) {
    if (!entry.entryName.startsWith('objects/')) continue;
    const hash = path.basename(entry.entryName, '.gz');
    // An object that is not a plain fingerprint is not one this program wrote,
    // and is left where it is rather than written somewhere it chose.
    if (!FINGERPRINT.test(hash)) continue;
    const p = store.objectPath(hash);
    if (!fs.existsSync(p)) {
      // An object is filed under the fingerprint of what it holds. Check that
      // it does, rather than trusting the name it arrived with; otherwise a
      // bundle could file one document under another's fingerprint.
      const packed = entry.getData();
      let content;
      try {
        content = zlib.gunzipSync(packed, { maxOutputLength: MAX_DOCUMENT_BYTES });
      } catch {
        continue;
      }
      if (sha256(content) !== hash) continue;
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, packed);
    }
  }

  // Foreign branch names carry their owner, so "main" from Priya arrives as
  // "priya/main" and never collides with the local main. A name that already
  // carries an owner keeps that owner across any number of hops: Carlos's
  // work relayed through Priya still arrives as "carlos/main", never as
  // "priya/carlos/main". A person's own branches coming home (the local
  // author's prefix) map back onto the local branch, where absorb either
  // fast forwards or parks a divergent head on a dated side branch. There is
  // no fixed ceiling on collaborators; each one simply owns a namespace.
  const slug = (s) => (s || 'unknown').toLowerCase().replace(/[^\w-]+/g, '-');
  const senderPrefix = slug(manifest.author);
  const selfPrefix = slug(workspace.config().author);
  const renamed = {};
  const localRefs = store.refs();
  const localCommits = store.commits();

  // Whether one version grew out of another, walking back through whatever
  // history is to hand: the arriving commits, and the ones already here.
  const descendsFrom = (head, ancestor) => {
    if (!ancestor) return false;
    const seen = new Set();
    let walk = [head];
    while (walk.length) {
      const id = walk.shift();
      if (!id || seen.has(id)) continue;
      if (id === ancestor) return true;
      seen.add(id);
      walk.push(...((commits[id] || localCommits[id] || {}).parents || []));
    }
    return false;
  };

  for (const [name, head] of Object.entries(manifest.branches)) {
    if (created) { renamed[name] = head; continue; }
    let target;
    if (name.includes('/')) {
      const owner = name.slice(0, name.indexOf('/'));
      target = owner === selfPrefix ? name.slice(owner.length + 1) : name;
    } else if (descendsFrom(head, localRefs.branches[name])) {
      // The incoming head descends from our branch of the same name, so this
      // is the same line of work moving forward. Fast forward rather than
      // creating a separate copy that would then need combining.
      target = name;
    } else {
      target = `${senderPrefix}/${name}`;
    }
    if (localRefs.branches[target] === head) continue;
    renamed[target] = head;
  }
  const added = store.absorb(commits, renamed);

  // Tasks and comments merge by id, additive only.
  const extras = store.extras();
  const haveTask = new Set(extras.tasks.map(t => t.id));
  const haveComment = new Set(extras.discussions.map(c => c.id));
  for (const t of manifest.extras?.tasks || []) if (!haveTask.has(t.id)) extras.tasks.push(t);
  for (const c of manifest.extras?.discussions || []) if (!haveComment.has(c.id)) extras.discussions.push(c);
  store.setExtras(extras);

  if (created) {
    const refs = store.refs();
    refs.head = Object.keys(refs.branches)[0] || 'main';
    fs.writeFileSync(path.join(store.dir, 'refs.json'), JSON.stringify(refs, null, 1));
  }
  return { docId: manifest.docId, title: manifest.title, from: manifest.author, created, commitsAdded: added };
}
