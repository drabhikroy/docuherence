// integrity.test.js
// What keeps each document's work in its own place. These cases cover a
// history taking in words that were never saved to it, a copy pointing at a
// version nobody can open, and a file in the shared folder costing far more
// than it should.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';

import { makeDocx, readDocx } from '../src/engine/docx.js';
import { Workspace } from '../src/engine/repo.js';
import { Store } from '../src/engine/store.js';
import { exportBundle, importBundle } from '../src/engine/bundle.js';
import { pullFromSyncFolder } from '../src/engine/sync.js';

function tmp(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `plm-${name}-`));
}

function person(name) {
  const ws = new Workspace(tmp(name));
  ws.setConfig({ ...ws.config(), author: name });
  return ws;
}

const textOf = (ws, docId, commit) => readDocx(ws.store(docId).getObject(commit.blob))
  .blocks.map(b => b.text).filter(Boolean);

// Rewrites a bundle in place: the manifest and the version list are handed to
// change, and whatever it leaves in them is written back.
function rewriteBundle(file, change) {
  const zip = new AdmZip(file);
  const manifest = JSON.parse(zip.readAsText('manifest.json'));
  const commits = JSON.parse(zip.readAsText('commits.json'));
  change(manifest, commits);
  zip.updateFile('manifest.json', Buffer.from(JSON.stringify(manifest)));
  zip.updateFile('commits.json', Buffer.from(JSON.stringify(commits)));
  const out = path.join(tmp('rewritten'), path.basename(file));
  zip.writeZip(out);
  return out;
}

// ---- Working files ----------------------------------------------------------

test('two documents with the same title never share a working file', () => {
  // Adding a second Report.docx, or receiving a colleague's document named
  // like one of your own, is ordinary. With a shared file, a save made in the
  // editor for one would be recorded into the history of both.
  const ws = person('abhik');
  const a = ws.createDocument('Report', { author: 'abhik' });
  const b = ws.createDocument('Report', { author: 'abhik' });
  const fileA = ws.workingPath(a, 'main');
  const fileB = ws.workingPath(b, 'main');
  assert.notEqual(fileA, fileB);
  assert.equal(path.basename(fileA), 'Report [main].docx', 'the editor no longer shows a readable name');

  fs.writeFileSync(fileB, makeDocx(['Only document B says this']));
  assert.equal(ws.commitWorkingFile(a, { author: 'abhik' }), null,
    'a save made for document B was recorded into document A');
  const saved = ws.commitWorkingFile(b, { author: 'abhik' });
  assert.deepEqual(textOf(ws, b, saved), ['Only document B says this']);
});

test('a long title and a long copy name still give a file that opens', () => {
  // A name past the file system limit cannot be created, which would leave a
  // document that never opens, and a half created one when it is new.
  const ws = person('abhik');
  const docId = ws.createDocument('A'.repeat(400), { author: 'abhik' });
  ws.branch(docId, 'b'.repeat(300));
  const file = ws.checkout(docId, 'b'.repeat(300));
  assert.ok(fs.existsSync(file));
  assert.ok(path.basename(file).length < 160, 'the name was not shortened');
  assert.equal(ws.listDocuments().length, 1);
});

// ---- Bundles ----------------------------------------------------------------

function sharedDocument() {
  const abhik = person('abhik');
  const docId = abhik.createDocument('Plan', { author: 'abhik' });
  const file = path.join(tmp('out'), 'plan.docu');
  exportBundle(abhik, docId, file, { author: 'abhik' });
  const jerry = person('jerry');
  importBundle(jerry, file);
  return { file, docId, jerry };
}

test('a bundle missing a version it lists is refused and changes nothing', () => {
  // A sync service that copies the history but not every version, or a
  // malicious file, must not move the receiver's main onto a version whose
  // content never arrived, since the document could then not be opened.
  const { file, docId, jerry } = sharedDocument();
  const before = jerry.store(docId).refs().branches.main;
  const partial = rewriteBundle(file, (manifest, commits) => {
    commits.deadbeefdeadbeef = {
      blob: 'f'.repeat(64), parents: [manifest.branches.main], branch: 'main',
      author: 'abhik', message: 'Saved in an editor', published: false, label: 'v0.0.2', ts: Date.now(),
    };
    manifest.branches.main = 'deadbeefdeadbeef';
  });
  assert.throws(() => importBundle(jerry, partial), /missing part of its history/);
  assert.equal(jerry.store(docId).refs().branches.main, before, 'main moved anyway');
  assert.equal(jerry.store(docId).commits().deadbeefdeadbeef, undefined, 'the unreadable version was kept');
  assert.doesNotThrow(() => jerry.checkout(docId, 'main'));
});

test('a bundle naming a copy that points nowhere is refused before anything is written', () => {
  const { file } = sharedDocument();
  const broken = rewriteBundle(file, (manifest) => {
    manifest.docId = 'fresh0001';
    manifest.branches.elsewhere = 'not-a-version';
  });
  const kim = person('kim');
  assert.throws(() => importBundle(kim, broken), /lists its copies/);
  assert.equal(fs.existsSync(path.join(kim.root, 'repos', 'fresh0001')), false,
    'a half imported document was left behind');
});

test('a copy name that is far too long or holds control characters is refused', () => {
  const { file } = sharedDocument();
  // A long name a person could really have, such as a long author name in
  // front of a long copy name, still arrives.
  const long = rewriteBundle(file, (manifest) => {
    manifest.docId = 'long0001';
    manifest.branches[`${'n'.repeat(300)}/${'c'.repeat(300)}`] = manifest.branches.main;
  });
  assert.doesNotThrow(() => importBundle(person('kim'), long));
  for (const name of ['x'.repeat(1025), 'line\nbreak']) {
    const odd = rewriteBundle(file, (manifest) => { manifest.branches[name] = manifest.branches.main; });
    assert.throws(() => importBundle(person('kim'), odd), /lists its copies/, JSON.stringify(name.slice(0, 12)));
  }
});

test('tasks and comments of the wrong shape are left out and the import completes', () => {
  // A task list that is not a list must not stop the import partway, and a
  // string must not arrive as one task per character.
  const { file, docId } = sharedDocument();
  const odd = rewriteBundle(file, (manifest) => {
    manifest.extras = {
      tasks: 'abc',
      discussions: [{ not: 'an id' }, 'loose text', { id: 'd9', author: 'abhik', text: 'Kept' }],
    };
  });
  const kim = person('kim');
  importBundle(kim, odd);
  const extras = kim.store(docId).extras();
  assert.deepEqual(extras.tasks, []);
  assert.deepEqual(extras.discussions.map(d => d.id), ['d9']);
});

// ---- The shared folder ------------------------------------------------------

test('a file the folder pass refused is not read again until it changes', () => {
  // A file that is not a bundle is read once and refused, not read whole
  // again every few seconds for as long as it sits in the folder.
  const folder = tmp('shared');
  const jerry = person('jerry');
  jerry.setConfig({ ...jerry.config(), syncFolder: folder });
  const stray = path.join(folder, 'notes.mallory.x.docu');
  fs.writeFileSync(stray, 'this is not a bundle');
  pullFromSyncFolder(jerry);
  const remembered = jerry.config().importedBundles.length;
  assert.equal(remembered, 1, 'the refusal was not remembered');
  pullFromSyncFolder(jerry);
  assert.equal(jerry.config().importedBundles.length, 1);

  // A file that changes, as a partly copied bundle does when the copy
  // finishes, is looked at again.
  fs.writeFileSync(stray, 'still not a bundle, but longer than before');
  pullFromSyncFolder(jerry);
  assert.equal(jerry.config().importedBundles.length, 2, 'a changed file was never looked at again');
});

test('a file larger than any bundle is refused without being read', { skip: process.platform === 'win32' }, () => {
  // Opening a zip reads all of it into memory, so size is checked first. The
  // file here is sparse: it reports its size without using the disk. Windows
  // may write every byte of it, so this one case runs on Mac and Linux.
  const folder = tmp('shared');
  const jerry = person('jerry');
  jerry.setConfig({ ...jerry.config(), syncFolder: folder });
  const huge = path.join(folder, 'film.mallory.x.docu');
  fs.closeSync(fs.openSync(huge, 'w'));
  fs.truncateSync(huge, 1024 * 1024 * 1024 + 1);
  const before = process.memoryUsage().rss;
  pullFromSyncFolder(jerry);
  const grew = process.memoryUsage().rss - before;
  assert.ok(grew < 256 * 1024 * 1024, `memory grew by ${Math.round(grew / 1048576)} MB`);
  assert.equal(jerry.config().importedBundles.length, 1);
});

// ---- History only grows ------------------------------------------------------

// A version record for the store tests below. They exercise how copies move,
// so the content each version points at does not matter.
const version = (parents) => ({
  blob: '0'.repeat(64), parents, branch: 'main', author: 'priya', message: '', published: false, ts: 1,
});

function storeWithPriya() {
  const store = Store.init(tmp('store'), { title: 'Plan' });
  store.absorb({ c1: version([]), c2: version(['c1']) }, { 'priya/main': 'c2' });
  return store;
}

test('work that does not follow from a copy is parked beside it, never written over it', () => {
  // Import adds to history. A copy that jumped to unrelated work would leave
  // the versions it pointed at with nothing pointing at them.
  const store = storeWithPriya();
  store.absorb({ c3: version(['c1']) }, { 'priya/main': 'c3' });
  const branches = store.refs().branches;
  assert.equal(branches['priya/main'], 'c2', 'the copy was moved onto unrelated work');
  const parked = Object.keys(branches).filter(n => n.startsWith('priya/main@'));
  assert.deepEqual(parked.map(n => branches[n]), ['c3']);

  // Work that does follow from the copy simply moves it forward.
  store.absorb({ c4: version(['c2']) }, { 'priya/main': 'c4' });
  assert.equal(store.refs().branches['priya/main'], 'c4');
});

test('two divergences on the same day are both parked', () => {
  const store = storeWithPriya();
  store.absorb({ c3: version(['c1']) }, { 'priya/main': 'c3' });
  store.absorb({ c5: version(['c1']) }, { 'priya/main': 'c5' });
  const branches = store.refs().branches;
  const parked = Object.keys(branches).filter(n => n.startsWith('priya/main@')).map(n => branches[n]);
  assert.deepEqual(parked.sort(), ['c3', 'c5'], 'the second parking took the place of the first');
});

test('when one version grew from the other, the older one is the base of a combine', () => {
  // Combining against an older base than the true one turns work both sides
  // already share into disagreements.
  const store = Store.init(tmp('base'), { title: 'Plan' });
  store.absorb({ c1: version([]), c2: version(['c1']), c3: version(['c2']) }, { main: 'c3' });
  assert.equal(store.mergeBase('c3', 'c2'), 'c2');
  assert.equal(store.mergeBase('c2', 'c3'), 'c2');
});

test('your own copy relayed back through a colleague comes home as itself', () => {
  // Abhik's main reaches Jerry as abhik/main. When Jerry's bundle carries it
  // back, it is Abhik's own main again, not a second copy under his name.
  const save = (ws, docId, text) => {
    fs.writeFileSync(ws.readWorkingMeta(docId).file, makeDocx([text]));
    return ws.commitWorkingFile(docId, { author: ws.config().author });
  };
  const out = (name) => path.join(tmp('relay'), name);
  const abhik = person('abhik');
  const docId = abhik.createDocument('Plan', { author: 'abhik' });
  const first = out('a1.docu');
  exportBundle(abhik, docId, first, { author: 'abhik' });
  const jerry = person('jerry');
  importBundle(jerry, first);
  jerry.checkout(docId, 'main');
  save(jerry, docId, 'Jerry wrote this');
  save(abhik, docId, 'Abhik wrote this');
  const second = out('a2.docu');
  exportBundle(abhik, docId, second, { author: 'abhik' });
  importBundle(jerry, second);
  assert.ok(jerry.store(docId).refs().branches['abhik/main'], 'Jerry did not receive Abhik\'s main');
  const back = out('j1.docu');
  exportBundle(jerry, docId, back, { author: 'jerry' });
  importBundle(abhik, back);
  const names = Object.keys(abhik.store(docId).refs().branches);
  assert.ok(!names.includes('abhik/main'), `Abhik now holds a copy of his own main: ${names.join(', ')}`);
  assert.ok(names.includes('jerry/main'));
});
