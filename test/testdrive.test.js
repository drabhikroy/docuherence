// testdrive.test.js
// The test drive plays a colleague who answers whatever the person does, so
// it is tried here along every route a person might take: changing a line,
// adding one, removing one, keeping their own wording, saving again while
// Jerry works, and deciding in the editor. Each route must finish with honest
// results, and a check must fail when the result it guards is wrong.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Workspace } from '../src/engine/repo.js';
import { makeDocx, readDocx } from '../src/engine/docx.js';
import { startDrive, observeDrive, jerryActs, driveStatus, endDrive, loadDrive, DRIVE_TITLE } from '../src/engine/testdrive.js';

const ME = 'Abhik Roy';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drive-test-'));
  const ws = new Workspace(dir);
  ws.setConfig({ ...ws.config(), author: ME });
  const s = startDrive(ws, { me: ME });
  const id = s.docId;
  const texts = () => {
    const st = ws.store(id);
    return readDocx(st.getObject(st.commits()[st.refs().branches.main].blob)).blocks.map(b => b.text);
  };
  const save = (arr, message = 'Saved in Word') => {
    fs.writeFileSync(ws.workingPath(id, 'main'), makeDocx(arr));
    return ws.commitWorkingFile(id, { author: ME, message });
  };
  const status = (id2) => driveStatus(ws).checks.find(c => c.id === id2).status;
  const done = () => fs.rmSync(dir, { recursive: true, force: true });
  return { ws, id, texts, save, status, done };
}

// Plays the rest of the drive the ordinary way, deciding with choice.
function finish(t, choice = 'accept') {
  const { ws, id } = t;
  ws.merge(id, 'jerry-garcia/main', 'main', { author: ME });
  observeDrive(ws);
  const p = ws.pendingChanges(id);
  if (p.length) {
    ws.settle(id, Object.fromEntries(p.map(g => [g.id, choice])), { author: ME });
    observeDrive(ws);
  }
  observeDrive(ws, { event: 'who' });
  const a = jerryActs(ws);
  if (a.landed === 'beside') ws.merge(id, 'jerry-garcia/main', 'main', { author: ME });
  observeDrive(ws);
  const lost = loadDrive(ws).facts.lost;
  const head = ws.store(id).refs().branches.main;
  const row = ws.compare(id, lost.from, head).rows.find(r => r.type === 'deleted');
  ws.bringBack(id, lost.from, row, { author: ME });
  return observeDrive(ws).drive;
}

test('the drive arrives as a practice document from Jerry, ready to change', () => {
  const t = setup();
  const docs = t.ws.listDocuments();
  assert.equal(docs.length, 1);
  assert.equal(docs[0].title, DRIVE_TITLE);
  assert.equal(t.ws.store(t.id).meta().practice, true);
  assert.equal(docs[0].latest.author, 'Jerry Garcia');
  assert.equal(driveStatus(t.ws).stage, 'save');
  t.done();
});

test('changing a line plays through to six passed checks', () => {
  const t = setup();
  const x = t.texts(); x[1] = 'We meet at Riverside Park at eleven, by the big oak.'; t.save(x);
  assert.equal(observeDrive(t.ws).react, true);
  jerryActs(t.ws);
  const end = finish(t);
  assert.equal(end.stage, 'done');
  assert.deepEqual(end.checks.map(c => c.status), Array(6).fill('passed'), JSON.stringify(end.checks, null, 1));
  t.done();
});

test('adding a line makes Jerry add his own in the same place', () => {
  const t = setup();
  const x = t.texts(); x.splice(3, 0, 'Bring sunscreen.'); t.save(x);
  observeDrive(t.ws);
  const a = jerryActs(t.ws);
  assert.match(a.drive.says, /You added “Bring sunscreen\.”/);
  const end = finish(t, 'reject');
  assert.deepEqual(end.checks.map(c => c.status), Array(6).fill('passed'), JSON.stringify(end.checks, null, 1));
  assert.ok(t.texts().includes('Bring sunscreen.'));
  t.done();
});

test('removing a line meets Jerry changing it', () => {
  const t = setup();
  const x = t.texts(); x.splice(4, 1); t.save(x);
  observeDrive(t.ws);
  const a = jerryActs(t.ws);
  assert.match(a.drive.says, /You removed/);
  const end = finish(t);
  assert.deepEqual(end.checks.map(c => c.status), Array(6).fill('passed'), JSON.stringify(end.checks, null, 1));
  t.done();
});

test('a save that changes no words is noticed and waited past', () => {
  const t = setup();
  t.save([...t.texts(), '']);
  const o = observeDrive(t.ws);
  assert.equal(o.drive.stage, 'save');
  assert.match(o.drive.says, /read the same/);
  t.done();
});

test('saving again while Jerry works still combines and checks honestly', () => {
  const t = setup();
  const x = t.texts(); x[2] = 'Everyone brings two dishes.'; t.save(x);
  observeDrive(t.ws);
  jerryActs(t.ws);
  const y = t.texts(); y[6] = 'We leave at dusk.'; t.save(y, 'Edited in Docuherence');
  const end = finish(t);
  assert.equal(end.checks.find(c => c.id === 'combine').status, 'passed');
  assert.ok(t.texts().includes('We leave at dusk.'));
  t.done();
});

test('typing the lost line back by hand is reported as not tried, not as a pass', () => {
  const t = setup();
  const x = t.texts(); x[0] = 'Sunday Picnic'; t.save(x);
  observeDrive(t.ws); jerryActs(t.ws);
  t.ws.merge(t.id, 'jerry-garcia/main', 'main', { author: ME });
  observeDrive(t.ws);
  const p = t.ws.pendingChanges(t.id);
  t.ws.settle(t.id, Object.fromEntries(p.map(g => [g.id, 'reject'])), { author: ME });
  observeDrive(t.ws);
  observeDrive(t.ws, { event: 'who' });
  jerryActs(t.ws);
  // The application brings the working file up to date when work arrives.
  t.ws.checkout(t.id, 'main');
  observeDrive(t.ws);
  const lost = loadDrive(t.ws).facts.lost;
  const now = t.texts();
  const before = readDocx(t.ws.store(t.id).getObject(t.ws.store(t.id).commits()[lost.from].blob)).blocks.map(b => b.text);
  const at = before.indexOf(lost.text);
  now.splice(at, 0, lost.text);
  t.save(now);
  const end = observeDrive(t.ws).drive;
  assert.equal(end.checks.find(c => c.id === 'bring').status, 'untried');
  t.done();
});

test('a combine that drops Jerry’s words fails the combine check', () => {
  const t = setup();
  const x = t.texts(); x[1] = 'We meet at the river at eleven.'; t.save(x);
  observeDrive(t.ws); jerryActs(t.ws);
  // A combine recorded with the right parents but only the person's words,
  // as a faulty combine would leave it.
  const st = t.ws.store(t.id);
  const refs = st.refs();
  st.addCommit({ blob: st.putObject(makeDocx(x)), parents: [refs.branches.main, refs.branches['jerry-garcia/main']],
    branch: 'main', author: ME, message: 'Combined work from Jerry Garcia' });
  observeDrive(t.ws);
  assert.equal(t.status('combine'), 'failed');
  t.done();
});

test('a decision that matches no choice fails the decide check', () => {
  const t = setup();
  const x = t.texts(); x[1] = 'We meet at the river at eleven.'; t.save(x);
  observeDrive(t.ws); jerryActs(t.ws);
  t.ws.merge(t.id, 'jerry-garcia/main', 'main', { author: ME });
  observeDrive(t.ws);
  const st = t.ws.store(t.id);
  st.addCommit({ blob: st.putObject(makeDocx(['Something else entirely'])), parents: [st.refs().branches.main],
    branch: 'main', author: ME, message: 'Settled 1 change' });
  observeDrive(t.ws);
  assert.equal(t.status('decide'), 'failed');
  t.done();
});

test('a wrong name from Who wrote this fails the who check', () => {
  const t = setup();
  const x = t.texts(); x[1] = 'We meet at the river at eleven.'; t.save(x);
  observeDrive(t.ws); jerryActs(t.ws);
  t.ws.merge(t.id, 'jerry-garcia/main', 'main', { author: ME });
  observeDrive(t.ws);
  const p = t.ws.pendingChanges(t.id);
  t.ws.settle(t.id, Object.fromEntries(p.map(g => [g.id, 'accept'])), { author: ME });
  observeDrive(t.ws);
  const original = Workspace.prototype.whoWrote;
  Workspace.prototype.whoWrote = function (...args) {
    return original.apply(this, args).map(c => c && { ...c, author: ME });
  };
  try { observeDrive(t.ws, { event: 'who' }); } finally { Workspace.prototype.whoWrote = original; }
  assert.equal(t.status('who'), 'failed');
  t.done();
});

test('a bring back that lands in the wrong place fails the bring check', () => {
  const t = setup();
  const x = t.texts(); x[1] = 'We meet at the river at eleven.'; t.save(x);
  observeDrive(t.ws); jerryActs(t.ws);
  t.ws.merge(t.id, 'jerry-garcia/main', 'main', { author: ME });
  observeDrive(t.ws);
  const p = t.ws.pendingChanges(t.id);
  t.ws.settle(t.id, Object.fromEntries(p.map(g => [g.id, 'accept'])), { author: ME });
  observeDrive(t.ws); observeDrive(t.ws, { event: 'who' }); jerryActs(t.ws); observeDrive(t.ws);
  const lost = loadDrive(t.ws).facts.lost;
  const st = t.ws.store(t.id);
  st.addCommit({ blob: st.putObject(makeDocx([lost.text, ...t.texts()])), parents: [st.refs().branches.main],
    branch: 'main', author: ME, message: 'Brought back a paragraph' });
  observeDrive(t.ws);
  assert.equal(t.status('bring'), 'failed');
  t.done();
});

test('the drive keeps going after a restart and ends cleanly', () => {
  const t = setup();
  const x = t.texts(); x[1] = 'We meet at the river.'; t.save(x);
  observeDrive(t.ws);
  const again = new Workspace(t.ws.root);
  assert.equal(observeDrive(again).react, true);
  endDrive(again);
  assert.equal(driveStatus(again), null);
  assert.equal(fs.existsSync(path.join(t.ws.root, 'testdrive')), false);
  assert.equal(again.listDocuments().length, 1);
  t.done();
});

test('someone named Jerry Garcia gets a different colleague', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drive-jerry-'));
  const ws = new Workspace(dir);
  ws.setConfig({ ...ws.config(), author: 'Jerry Garcia' });
  const s = startDrive(ws, { me: 'Jerry Garcia' });
  assert.equal(s.friend, 'Bob Weir');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('an older copy of your own work relayed back by someone is not parked as a side copy', async () => {
  const { exportBundle, importBundle } = await import('../src/engine/bundle.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-'));
  const ada = new Workspace(path.join(dir, 'ada')); ada.setConfig({ ...ada.config(), author: 'Ada' });
  const ben = new Workspace(path.join(dir, 'ben')); ben.setConfig({ ...ben.config(), author: 'Ben' });
  const file = path.join(dir, 'a.docx');
  fs.writeFileSync(file, makeDocx(['One', 'Two']));
  const id = ada.addDocument(file, { author: 'Ada' });
  const saveAda = (words) => {
    fs.writeFileSync(ada.workingPath(id, 'main'), makeDocx(words));
    ada.commitWorkingFile(id, { author: 'Ada', message: 'Saved' });
  };
  const hand = (from, to, who, n) => {
    exportBundle(from, id, path.join(dir, `${n}.docu`), { author: who });
    importBundle(to, path.join(dir, `${n}.docu`));
  };
  hand(ada, ben, 'Ada', 1);
  // Ben writes too, so Ada's next file arrives beside his work under her name.
  ben.checkout(id, 'main');
  fs.writeFileSync(ben.workingPath(id, 'main'), makeDocx(['One by Ben', 'Two']));
  ben.commitWorkingFile(id, { author: 'Ben', message: 'Saved' });
  saveAda(['One', 'Two, and more']);
  hand(ada, ben, 'Ada', 2);
  // Ada moves on again; Ben then sends his copy, which still holds her
  // second version under her name.
  saveAda(['One', 'Two, and more', 'Three']);
  hand(ben, ada, 'Ben', 3);
  const branches = Object.keys(ada.store(id).refs().branches);
  assert.ok(!branches.some(b => b.includes('@')), branches.join());
  assert.equal(readDocx(ada.store(id).getObject(ada.store(id).commits()[ada.store(id).refs().branches.main].blob)).blocks.length, 3);
  fs.rmSync(dir, { recursive: true, force: true });
});
