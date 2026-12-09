// features.test.js
// The tools that let several people work on one document without losing
// anything: who wrote each paragraph, bringing back part of an older version,
// a change report anyone can open in Word, deciding tracked changes here,
// Recently removed, backups, and the history check.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { readDocx, makeDocx } from '../src/engine/docx.js';
import { Workspace } from '../src/engine/repo.js';
import { exportBundle, importBundle } from '../src/engine/bundle.js';
import { writeBackup, readBackup } from '../src/engine/backup.js';

function tmp(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `docu-${name}-`));
}

// A document with a known history: Ada writes three paragraphs, Ben changes
// the second, and Ada adds a fourth.
function written() {
  const ws = new Workspace(tmp('ws'));
  const first = path.join(tmp('src'), 'Plan.docx');
  fs.writeFileSync(first, makeDocx(['Opening line', 'Middle line', 'Closing line']));
  const docId = ws.addDocument(first, { author: 'Ada' });
  const save = (paragraphs, author) => {
    fs.writeFileSync(ws.workingPath(docId, 'main'), makeDocx(paragraphs));
    return ws.commitWorkingFile(docId, { author, message: 'Saved' });
  };
  const ben = save(['Opening line', 'Middle line, sharpened', 'Closing line'], 'Ben');
  const ada = save(['Opening line', 'Middle line, sharpened', 'Closing line', 'A late thought'], 'Ada');
  return { ws, docId, ben, ada, save };
}

const textOf = (ws, docId) => {
  const store = ws.store(docId);
  const refs = store.refs();
  const head = store.commits()[refs.branches[refs.head]];
  return readDocx(store.getObject(head.blob)).blocks.map(b => b.text);
};

test('each paragraph is credited to whoever last changed it', () => {
  const { ws, docId, ben, ada } = written();
  const credit = ws.whoWrote(docId);
  assert.deepEqual(credit.map(c => c.author), ['Ada', 'Ben', 'Ada', 'Ada']);
  assert.equal(credit[1].commitId, ben.id);
  assert.equal(credit[3].commitId, ada.id);
  assert.notEqual(credit[0].commitId, ada.id, 'the opening line dates from the first version');
});

test('work that came in through a combine stays credited to its writer', () => {
  const { ws, docId } = written();
  ws.branch(docId, 'cleo-draft');
  fs.writeFileSync(ws.workingPath(docId, 'cleo-draft'),
    makeDocx(['Opening line', 'Middle line, sharpened', 'Closing line, by Cleo', 'A late thought']));
  ws.commitWorkingFile(docId, { author: 'Cleo', message: 'Saved' });
  ws.checkout(docId, 'main');
  ws.merge(docId, 'cleo-draft', 'main', { author: 'Ada' });
  const credit = ws.whoWrote(docId);
  assert.equal(credit[2].author, 'Cleo', 'pressing Combine does not make Ada the writer');
  assert.equal(credit[1].author, 'Ben');
});

test('an edited paragraph can be brought back on its own', () => {
  const { ws, docId } = written();
  const store = ws.store(docId);
  const first = Object.entries(store.commits()).find(([, c]) => !c.parents.length)[0];
  const c = ws.bringBack(docId, first, { type: 'edited', a: 1, b: 1 }, { author: 'Ada' });
  assert.ok(c.message.startsWith('Brought back a paragraph'));
  assert.deepEqual(textOf(ws, docId), ['Opening line', 'Middle line', 'Closing line', 'A late thought']);
});

test('a removed paragraph goes back where it used to be', () => {
  const { ws, docId, save } = written();
  const before = ws.store(docId).refs().branches.main;
  save(['Opening line', 'Closing line', 'A late thought'], 'Ben');
  ws.bringBack(docId, before, { type: 'deleted', a: 1 }, { author: 'Ada' });
  assert.deepEqual(textOf(ws, docId), ['Opening line', 'Middle line, sharpened', 'Closing line', 'A late thought']);
});

test('a paragraph that cannot be found in the comparison is refused, not guessed', () => {
  const { ws, docId } = written();
  const head = ws.store(docId).refs().branches.main;
  assert.throws(() => ws.bringBack(docId, head, { type: 'edited', a: 0, b: 0 }), /cannot be brought back/);
});

test('a change report opens to the newer wording and rejects back to the older', () => {
  const { ws, docId, ben } = written();
  const older = ben.parents[0];
  const buf = ws.changeReport(docId, older, ben.id);
  const xml = readDocx(buf).blocks.map(b => b.xml).join('');
  assert.match(xml, /w:author="Ben"/);
  assert.match(xml, /<w:ins\b/);
  assert.equal(ws.changeReport(docId, ben.id, ben.id), null, 'nothing to report between a version and itself');
});

test('a disagreement from a combine can be settled here either way', () => {
  for (const [choice, expected] of [['accept', 'Middle line, as Cleo has it'], ['reject', 'Middle line, sharpened']]) {
    const { ws, docId, save } = written();
    ws.branch(docId, 'cleo-draft');
    fs.writeFileSync(ws.workingPath(docId, 'cleo-draft'),
      makeDocx(['Opening line', 'Middle line, as Cleo has it', 'Closing line', 'A late thought']));
    ws.commitWorkingFile(docId, { author: 'Cleo', message: 'Saved' });
    ws.checkout(docId, 'main');
    save(['Opening line', 'Middle line, sharpened again', 'Closing line', 'A late thought'], 'Ada');
    // Ada's newest reading differs from Cleo's in the same paragraph.
    const { conflicts } = ws.merge(docId, 'cleo-draft', 'main', { author: 'Ada' });
    assert.equal(conflicts.length, 1);
    const pending = ws.pendingChanges(docId);
    assert.equal(pending.length, 1);
    assert.ok(pending[0].settleable);
    const decisions = { [pending[0].id]: choice };
    const c = ws.settle(docId, decisions, { author: 'Ada' });
    assert.ok(c);
    const text = textOf(ws, docId);
    assert.equal(text[1], choice === 'accept' ? expected : 'Middle line, sharpened again');
    assert.equal(ws.pendingChanges(docId).length, 0, 'nothing is left waiting');
  }
});

test('a removed document waits in Recently removed and comes back whole', () => {
  const { ws, docId } = written();
  const versions = Object.keys(ws.store(docId).commits()).length;
  ws.removeDocument(docId);
  assert.equal(ws.listDocuments().length, 0);
  const removed = ws.listRemoved();
  assert.equal(removed.length, 1);
  assert.equal(removed[0].title, 'Plan');
  assert.equal(removed[0].versions, versions);
  ws.restoreRemoved(docId);
  assert.equal(ws.listDocuments().length, 1);
  assert.equal(Object.keys(ws.store(docId).commits()).length, versions);
  assert.equal(ws.listRemoved().length, 0);
});

test('a removed document that returned some other way is joined, not replaced', () => {
  const { ws, docId } = written();
  const bundle = path.join(tmp('b'), 'plan.docu');
  exportBundle(ws, docId, bundle, { author: 'Ada' });
  ws.removeDocument(docId);
  importBundle(ws, bundle);
  fs.writeFileSync(ws.workingPath(docId, 'main'), makeDocx(['Something new since']));
  ws.commitWorkingFile(docId, { author: 'Ada', message: 'Saved' });
  const now = Object.keys(ws.store(docId).commits()).length;
  ws.restoreRemoved(docId);
  assert.equal(Object.keys(ws.store(docId).commits()).length, now, 'nothing doubled and nothing lost');
});

test('only old removals are cleared away by the timed clear', () => {
  const { ws, docId } = written();
  ws.removeDocument(docId);
  assert.equal(ws.purgeRemoved({ before: Date.now() - 1000 }), 0);
  assert.equal(ws.purgeRemoved({ before: Date.now() + 1000 }), 1);
  assert.equal(ws.listRemoved().length, 0);
});

test('a removed id that names a folder outside the workspace is refused', () => {
  const ws = new Workspace(tmp('ws'));
  assert.throws(() => ws.removeDocument('../outside'), /Not a document id/);
  assert.throws(() => ws.restoreRemoved('../outside'), /Not a document id/);
});

test('a backup restores every document with its whole history', () => {
  const { ws, docId } = written();
  const file = path.join(tmp('bk'), 'all.docubackup');
  assert.deepEqual(writeBackup(ws, file, { author: 'Ada' }), { documents: 1 });
  const fresh = new Workspace(tmp('fresh'));
  const r = readBackup(fresh, file);
  assert.equal(r.failed.length, 0);
  assert.equal(r.restored.length, 1);
  assert.deepEqual(textOf(fresh, docId), textOf(ws, docId));
  assert.equal(Object.keys(fresh.store(docId).commits()).length, Object.keys(ws.store(docId).commits()).length);
  // Restoring again adds nothing and changes nothing.
  const again = readBackup(fresh, file);
  assert.equal(again.restored[0].added, 0);
});

test('a file that is not a backup is refused, and a damaged document is reported alone', () => {
  const ws = new Workspace(tmp('ws'));
  const notBackup = path.join(tmp('x'), 'x.docubackup');
  const zip = new AdmZip();
  zip.addFile('manifest.json', Buffer.from('{"format":"something-else"}'));
  zip.writeZip(notBackup);
  assert.throws(() => readBackup(ws, notBackup), /not a Docuherence backup/);

  const { ws: source } = written();
  const good = path.join(tmp('bk'), 'all.docubackup');
  writeBackup(source, good);
  const mixed = new AdmZip(good);
  mixed.addFile('documents/broken.docu', Buffer.from('not a zip at all'));
  mixed.addFile('../escape.docu', Buffer.from('ignored'));
  mixed.writeZip(good);
  const r = readBackup(ws, good);
  assert.equal(r.restored.length, 1);
  assert.equal(r.failed.length, 1);
  assert.equal(r.failed[0].name, 'broken');
});

test('the history check finds missing and damaged content and says which document', () => {
  const { ws, docId } = written();
  assert.deepEqual(ws.verify().problems, []);
  const store = ws.store(docId);
  const blobs = [...new Set(Object.values(store.commits()).map(c => c.blob))];
  fs.writeFileSync(store.objectPath(blobs[0]), 'damaged');
  fs.rmSync(store.objectPath(blobs[1]));
  const report = ws.verify();
  assert.equal(report.documents, 1);
  const kinds = report.problems.map(p => p.what).sort();
  assert.deepEqual(kinds, ['damaged', 'missing']);
  assert.ok(report.problems.every(p => p.title === 'Plan'));
});

test('a bundle that names a version or copy after the inner workings of an object is refused', () => {
  const { ws, docId } = written();
  const file = path.join(tmp('b'), 'plan.docu');
  exportBundle(ws, docId, file, { author: 'Ada' });
  const hostile = (edit) => {
    const zip = new AdmZip(file);
    const manifest = JSON.parse(zip.readAsText('manifest.json'));
    const commits = JSON.parse(zip.readAsText('commits.json'));
    edit(manifest, commits);
    zip.updateFile('manifest.json', Buffer.from(JSON.stringify(manifest)));
    zip.updateFile('commits.json', Buffer.from(JSON.stringify(commits)));
    const out = path.join(tmp('h'), 'h.docu');
    zip.writeZip(out);
    return out;
  };
  const other = new Workspace(tmp('other'));
  assert.throws(() => importBundle(other, hostile((m) => {
    Object.defineProperty(m.branches, '__proto__', { value: Object.values(m.branches)[0], enumerable: true });
  })), /not allowed/);
  assert.throws(() => importBundle(other, hostile((_m, c) => { Object.values(c)[0].author = { html: '<b>' }; })), /not allowed/);
  assert.throws(() => importBundle(other, hostile((_m, c) => { Object.values(c)[0].parents = 'nope'; })), /not allowed/);
});

test('a disagreement settled in a colleague’s favor stays credited to the colleague', () => {
  const { ws, docId, save } = written();
  ws.branch(docId, 'cleo-draft');
  fs.writeFileSync(ws.workingPath(docId, 'cleo-draft'),
    makeDocx(['Opening line', 'Middle line, as Cleo has it', 'Closing line', 'A late thought']));
  ws.commitWorkingFile(docId, { author: 'Cleo', message: 'Saved' });
  ws.checkout(docId, 'main');
  save(['Opening line', 'Middle line, sharpened again', 'Closing line', 'A late thought'], 'Ada');
  ws.merge(docId, 'cleo-draft', 'main', { author: 'Ada' });
  const [group] = ws.pendingChanges(docId);
  ws.settle(docId, { [group.id]: 'accept' }, { author: 'Ada' });
  assert.equal(ws.whoWrote(docId)[1].author, 'Cleo');
});

test('a paragraph brought back from an older version is credited to its writer', () => {
  const { ws, docId, ben, save } = written();
  save(['Opening line', 'Middle line, ruined', 'Closing line', 'A late thought'], 'Ada');
  ws.bringBack(docId, ben.id, { type: 'edited', a: 1, b: 1 }, { author: 'Ada' });
  assert.equal(ws.whoWrote(docId)[1].author, 'Ben');
});
