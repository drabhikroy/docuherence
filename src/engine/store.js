// store.js
// On disk layout for one document repository. Everything lives in a single
// folder the user owns, nothing leaves the machine:
//   objects/aa/bbbb...   gzip compressed docx snapshots, named by sha256
//   commits.json         the full version graph
//   refs.json            branch heads and the active branch
//   meta.json            document identity and title
//   extras.json          tasks and discussion threads tied to this document
// Snapshots are whole files rather than deltas. Word documents are already
// compressed and rarely exceed a few megabytes, so whole snapshots keep the
// store simple, corruption resistant, and trivially portable.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

// The largest document this program will unpack. Word documents with many
// pictures can reach tens of megabytes; this leaves generous room while still
// refusing anything built to exhaust memory.
export const MAX_DOCUMENT_BYTES = 512 * 1024 * 1024;

export function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function readJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}

// Writes through a temp file then renames, so a crash mid write never leaves
// a half written graph behind.
function writeJson(p, data) {
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
  renameWithRetry(tmp, p);
}

// On Windows a rename over an existing file fails for a moment whenever
// something else has it open, and virus scanners and the search indexer open
// freshly written files as a matter of course. The hold lasts milliseconds,
// so a few short waits clear it. Anywhere else the first attempt succeeds.
const BRIEF = new Int32Array(new SharedArrayBuffer(4));
function renameWithRetry(from, to, attempts = 6) {
  for (let i = 1; ; i++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      const transient = err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES';
      if (!transient || i >= attempts) throw err;
      Atomics.wait(BRIEF, 0, 0, 20 * i);
    }
  }
}

export class Store {
  constructor(dir) {
    this.dir = dir;
  }

  static init(dir, meta) {
    fs.mkdirSync(path.join(dir, 'objects'), { recursive: true });
    const s = new Store(dir);
    writeJson(path.join(dir, 'meta.json'), meta);
    writeJson(path.join(dir, 'commits.json'), {});
    writeJson(path.join(dir, 'refs.json'), { branches: {}, head: 'main', counters: {} });
    writeJson(path.join(dir, 'extras.json'), { tasks: [], discussions: [] });
    return s;
  }

  meta() { return readJson(path.join(this.dir, 'meta.json'), {}); }
  setMeta(m) { writeJson(path.join(this.dir, 'meta.json'), m); }
  commits() { return readJson(path.join(this.dir, 'commits.json'), {}); }
  setCommits(c) { writeJson(path.join(this.dir, 'commits.json'), c); }
  setRefs(r) { writeJson(path.join(this.dir, 'refs.json'), r); }
  refs() { return readJson(path.join(this.dir, 'refs.json'), { branches: {}, head: 'main', counters: {} }); }
  extras() { return readJson(path.join(this.dir, 'extras.json'), { tasks: [], discussions: [] }); }
  setExtras(e) { writeJson(path.join(this.dir, 'extras.json'), e); }

  objectPath(hash) {
    return path.join(this.dir, 'objects', hash.slice(0, 2), hash.slice(2) + '.gz');
  }

  hasObject(hash) { return fs.existsSync(this.objectPath(hash)); }

  putObject(buf) {
    const hash = sha256(buf);
    const p = this.objectPath(hash);
    if (!fs.existsSync(p)) {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, zlib.gzipSync(buf));
    }
    return hash;
  }

  // Objects can arrive from other machines, so decompression is capped. A
  // small gzip file can expand to many gigabytes, and without a ceiling one
  // such object would exhaust memory every time it was read.
  getObject(hash) {
    return zlib.gunzipSync(fs.readFileSync(this.objectPath(hash)),
      { maxOutputLength: MAX_DOCUMENT_BYTES });
  }

  // Records a new version. parents carries one id normally and two for a
  // merge. The label follows Simul's convention: v0.0.N drafts on a counter
  // per branch, and published milestones claim v1.0, v2.0 and so on.
  addCommit({ blob, parents, branch, author, message, published = false, label = null, ts = null }) {
    const commits = this.commits();
    const refs = this.refs();
    if (!label) {
      if (published) {
        const major = 1 + Object.values(commits).filter(c => c.published).length;
        label = `v${major}.0`;
      } else {
        refs.counters[branch] = (refs.counters[branch] || 0) + 1;
        label = `v0.0.${refs.counters[branch]}`;
      }
    }
    const body = { blob, parents, branch, author, message, published, label, ts: ts || Date.now() };
    const id = sha256(Buffer.from(JSON.stringify(body))).slice(0, 16);
    commits[id] = body;
    refs.branches[branch] = id;
    writeJson(path.join(this.dir, 'commits.json'), commits);
    writeJson(path.join(this.dir, 'refs.json'), refs);
    return { id, ...body };
  }

  setHead(branch) {
    const refs = this.refs();
    refs.head = branch;
    writeJson(path.join(this.dir, 'refs.json'), refs);
  }

  createBranch(name, fromCommitId) {
    const refs = this.refs();
    if (refs.branches[name]) throw new Error(`Branch ${name} already exists`);
    refs.branches[name] = fromCommitId;
    writeJson(path.join(this.dir, 'refs.json'), refs);
  }

  // The base of a three way merge: a shared ancestor of both heads that no
  // other shared ancestor descends from. Taking merely the first shared
  // ancestor found would sometimes pick an older one, when one side reaches it
  // by a shorter path through an earlier combine, and every change made since
  // would then look like a disagreement. Where two such ancestors exist, as
  // after two people each combined the other's work, the most recent is used.
  mergeBase(idA, idB) {
    const commits = this.commits();
    const ancestors = (...starts) => {
      const seen = new Set();
      const walk = [...starts];
      while (walk.length) {
        const id = walk.pop();
        if (!id || seen.has(id) || !commits[id]) continue;
        seen.add(id);
        walk.push(...(commits[id].parents || []));
      }
      return seen;
    };
    const ofA = ancestors(idA);
    const shared = [...ancestors(idB)].filter(id => ofA.has(id));
    if (!shared.length) return null;
    // Everything older than some shared version, found in one walk.
    const below = ancestors(...shared.flatMap(id => commits[id].parents || []));
    const best = shared.filter(id => !below.has(id));
    best.sort((x, y) => (commits[y].ts || 0) - (commits[x].ts || 0) || (x < y ? -1 : 1));
    return best[0];
  }

  // History of one branch, newest first, following first parents so merge
  // commits appear once on the branch they landed on.
  branchLog(branch) {
    const commits = this.commits();
    const refs = this.refs();
    const log = [];
    let id = refs.branches[branch];
    while (id && commits[id]) {
      log.push({ id, ...commits[id] });
      id = (commits[id].parents || [])[0];
    }
    return log;
  }

  // Merges foreign commits and refs into this store. Used by bundle import.
  // Existing commits are never rewritten, so history only ever grows.
  absorb(foreignCommits, foreignBranches) {
    const commits = this.commits();
    const refs = this.refs();
    let added = 0;
    for (const [id, c] of Object.entries(foreignCommits)) {
      if (!commits[id]) { commits[id] = c; added++; }
    }
    for (const [name, head] of Object.entries(foreignBranches)) {
      if (!refs.branches[name]) {
        refs.branches[name] = head;
      } else if (refs.branches[name] !== head) {
        // The same remote branch moved forward: fast forward if our copy is
        // an ancestor of the incoming head, otherwise keep both readable by
        // parking the incoming head on a dated side branch.
        const incoming = new Set();
        let walk = [head];
        while (walk.length) {
          const id = walk.shift();
          if (!id || incoming.has(id)) continue;
          incoming.add(id);
          walk.push(...(commits[id]?.parents || []));
        }
        if (incoming.has(refs.branches[name])) {
          refs.branches[name] = head;
        } else if (!new Set(Object.values(refs.branches)).has(head)) {
          // The parked name carries the date, and a counter after the first,
          // so a second divergence on the same day never takes the place of the
          // first and leaves its versions with nothing pointing at them.
          const day = new Date().toISOString().slice(0, 10);
          let parked = `${name}@${day}`;
          let n = 2;
          while (refs.branches[parked]) parked = `${name}@${day}-${n++}`;
          refs.branches[parked] = head;
        }
      }
    }
    writeJson(path.join(this.dir, 'commits.json'), commits);
    writeJson(path.join(this.dir, 'refs.json'), refs);
    return added;
  }
}
