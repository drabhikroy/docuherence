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
import { Store } from './store.js';

const FORMAT = 'docuherence-bundle-1';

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
  const zip = new AdmZip(bundlePath);
  const manifest = JSON.parse(zip.readAsText('manifest.json'));
  if (manifest.format !== FORMAT) throw new Error('This file is not a Docuherence bundle');
  const commits = JSON.parse(zip.readAsText('commits.json'));
  return { manifest, commitCount: Object.keys(commits).length };
}

// Imports a bundle. If the document already exists locally, the incoming
// history is absorbed and foreign branches appear beside local ones, ready
// to compare and merge. If it does not exist, a new repository is created.
export function importBundle(workspace, bundlePath) {
  const zip = new AdmZip(bundlePath);
  const manifest = JSON.parse(zip.readAsText('manifest.json'));
  if (manifest.format !== FORMAT) throw new Error('This file is not a Docuherence bundle');
  const commits = JSON.parse(zip.readAsText('commits.json'));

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
    const p = store.objectPath(hash);
    if (!fs.existsSync(p)) {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, entry.getData());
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
      // Their work grew straight out of what this copy already holds, so this
      // is the same line of work moving forward, not a second copy of it. It
      // used to fork anyway: two people who never disagreed about anything
      // still ended up with a copy each, and had to combine to read what the
      // other one wrote. Nothing here is a disagreement, so nothing here
      // needs settling, and the branch simply moves up.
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
