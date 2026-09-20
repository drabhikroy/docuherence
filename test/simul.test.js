// simul.test.js
// Covers the collaboration mechanics modeled on Simul Docs: automatic
// branching when a save collides with newer history, conflicts written as
// native Word tracked changes, and the external review round trip.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import AdmZip from 'adm-zip';
import { makeDocx, readDocx, wrapTracked } from '../src/engine/docx.js';
import { Workspace } from '../src/engine/repo.js';

function tmp(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `plm-${name}-`));
}

function assertWellFormed(buf) {
  const zip = new AdmZip(buf);
  const p = path.join(os.tmpdir(), `wf-${Date.now()}-${Math.random()}.xml`);
  fs.writeFileSync(p, zip.readAsText('word/document.xml'));
  execFileSync('python3', ['-c', `import xml.dom.minidom; xml.dom.minidom.parse('${p}')`]);
  fs.unlinkSync(p);
}

test('a save built on stale history grows a parallel branch instead of overwriting', () => {
  const root = tmp('collide');
  const ws = new Workspace(root);
  const src = path.join(root, 'plan.docx');
  fs.writeFileSync(src, makeDocx(['Alpha', 'Beta']));
  const docId = ws.addDocument(src, { author: 'Abhik' });

  // Word opens the working copy, cut from v0.0.1.
  ws.checkout(docId, 'main');
  const wp = ws.workingPath(docId, 'main');
  const openCopy = fs.readFileSync(wp);

  // While Word holds the file, a collaborator's work arrives through the
  // sync folder and fast forwards main. A pull moves the branch pointer
  // without touching the open working copy, which is exactly the collision.
  const store0 = ws.store(docId);
  store0.addCommit({
    blob: store0.putObject(makeDocx(['Alpha from Priya', 'Beta'])),
    parents: [store0.refs().branches.main], branch: 'main',
    author: 'Priya', message: 'Arrived by sync',
  });

  // Word now saves the copy that was cut from the older version. The save
  // must not build on Priya's history, and must not be lost either.
  const zip = new AdmZip(openCopy);
  zip.updateFile('word/document.xml', Buffer.from(
    zip.readAsText('word/document.xml').replace('>Beta<', '>Beta from Abhik<'), 'utf8'));
  fs.writeFileSync(wp, zip.toBuffer());
  const c = ws.commitWorkingFile(docId, { author: 'Abhik' });

  assert.ok(c.parallelBranch, 'the save was diverted to a parallel branch');
  const refs = ws.store(docId).refs();
  assert.ok(refs.branches[c.parallelBranch], 'the parallel branch exists');
  assert.equal(refs.head, c.parallelBranch, 'the view follows the person to their own work');

  // Both lines of work are intact and a merge reconciles them cleanly,
  // since they touched different paragraphs.
  const { conflicts } = ws.merge(docId, c.parallelBranch, 'main', { author: 'Abhik' });
  assert.equal(conflicts.length, 0);
  const store = ws.store(docId);
  const finalDoc = readDocx(store.getObject(store.commits()[store.refs().branches.main].blob));
  const texts = finalDoc.blocks.map(b => b.text);
  assert.ok(texts.includes('Alpha from Priya'));
  assert.ok(texts.includes('Beta from Abhik'));
});

test('a second save on the parallel branch stays on that branch', () => {
  const root = tmp('collide2');
  const ws = new Workspace(root);
  const src = path.join(root, 'plan.docx');
  fs.writeFileSync(src, makeDocx(['One', 'Two']));
  const docId = ws.addDocument(src, { author: 'Abhik' });

  ws.checkout(docId, 'main');
  const wp = ws.workingPath(docId, 'main');
  const store0 = ws.store(docId);
  store0.addCommit({
    blob: store0.putObject(makeDocx(['One updated', 'Two'])),
    parents: [store0.refs().branches.main], branch: 'main',
    author: 'Priya', message: 'Arrived by sync',
  });

  fs.writeFileSync(wp, makeDocx(['One', 'Two edited']));
  const first = ws.commitWorkingFile(docId, { author: 'Abhik' });
  assert.ok(first.parallelBranch);

  // Word keeps the same file open and saves again; the follow up save must
  // continue the parallel branch, not fork a second one.
  fs.writeFileSync(wp, makeDocx(['One', 'Two edited twice']));
  const second = ws.commitWorkingFile(docId, { author: 'Abhik' });
  assert.equal(second.parallelBranch, undefined, 'no second fork');
  assert.equal(second.branch, first.parallelBranch, 'the follow up landed on the same branch');
  assert.equal(second.label, 'v0.0.2', 'labels continue on the parallel branch');
});

test('a disagreement inside a paragraph marks only the words that differ', () => {
  const root = tmp('tracked');
  const ws = new Workspace(root);
  const src = path.join(root, 'terms.docx');
  const clause = (pct) => `The fee is ${pct} percent of the total contract value, `
    + 'payable on completion, and no other charge applies to the work described above.';
  fs.writeFileSync(src, makeDocx(['Preamble', clause('5'), 'Signature']));
  const docId = ws.addDocument(src, { author: 'Abhik' });

  ws.branch(docId, 'counsel');
  fs.writeFileSync(ws.workingPath(docId, 'counsel'),
    makeDocx(['Preamble', clause('7'), 'Signature']));
  ws.commitWorkingFile(docId, { author: 'Counsel' });

  ws.checkout(docId, 'main');
  fs.writeFileSync(ws.workingPath(docId, 'main'),
    makeDocx(['Preamble', clause('4'), 'Signature']));
  ws.commitWorkingFile(docId, { author: 'Abhik' });

  const { commit, conflicts } = ws.merge(docId, 'counsel', 'main', { author: 'Abhik' });
  assert.equal(conflicts.length, 1);
  const buf = ws.store(docId).getObject(commit.blob);
  assertWellFormed(buf);
  const xml = new AdmZip(buf).readAsText('word/document.xml');

  // The clause appears once, not once struck out and once again underneath.
  assert.equal(readDocx(buf).blocks.length, 3, 'the paragraph was rebuilt, not duplicated');
  const struck = [...xml.matchAll(/<w:delText[^>]*>([^<]*)<\/w:delText>/g)].map(m => m[1]).join('');
  const added = [...xml.matchAll(/<w:ins\b[\s\S]*?<w:t[^>]*>([^<]*)<\/w:t>/g)].map(m => m[1]).join('');
  assert.equal(struck, '4', 'only this side figure is struck out');
  assert.equal(added, '7', 'only the incoming figure is added');
  assert.ok(!/payable on completion[\s\S]*payable on completion/.test(xml),
    'the words both sides agree on are written once');
  assert.match(xml, /w:date="\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z"/, 'revision dates are ISO formatted');
  assert.match(xml, /w:author="Abhik"/);
  assert.match(xml, /w:author="Counsel"/);
});

test('a disagreement the paragraphs cannot be paired for keeps both readings whole', () => {
  const root = tmp('tracked-whole');
  const ws = new Workspace(root);
  const src = path.join(root, 'notes.docx');
  fs.writeFileSync(src, makeDocx(['Preamble', 'The fee is 5 percent', 'Signature']));
  const docId = ws.addDocument(src, { author: 'Abhik' });

  // Counsel rewrites the clause. This side splits it into two paragraphs, so
  // there is no one paragraph on this side that answers the one on theirs.
  ws.branch(docId, 'counsel');
  fs.writeFileSync(ws.workingPath(docId, 'counsel'),
    makeDocx(['Preamble', 'The fee is 7 percent', 'Signature']));
  ws.commitWorkingFile(docId, { author: 'Counsel' });

  ws.checkout(docId, 'main');
  fs.writeFileSync(ws.workingPath(docId, 'main'),
    makeDocx(['Preamble', 'The fee is 4 percent', 'Payable on completion', 'Signature']));
  ws.commitWorkingFile(docId, { author: 'Abhik' });

  const { commit, conflicts } = ws.merge(docId, 'counsel', 'main', { author: 'Abhik' });
  assert.equal(conflicts.length, 1);
  const buf = ws.store(docId).getObject(commit.blob);
  assertWellFormed(buf);
  const xml = new AdmZip(buf).readAsText('word/document.xml');

  // Both readings survive in full, and each paragraph mark carries its own
  // flag so accepting or rejecting removes the paragraph break as well.
  assert.ok(/<w:pPr><w:rPr><w:del /.test(xml), 'ours paragraph mark is flagged deleted');
  assert.ok(/<w:pPr><w:rPr><w:ins /.test(xml), 'theirs paragraph mark is flagged inserted');
  assert.ok(xml.includes('<w:delText'), 'deleted text moved into w:delText');
});

// A block that already carries somebody unaccepted work is the ordinary case,
// not the awkward one: it is what every copy looks like after a combine that
// nobody has settled yet. Refusing it was what pushed merges onto the shaded
// marker path and let one set of markers end up inside another.
test('one author deleting another author unaccepted insertion keeps both names', () => {
  const jerrysInsertion =
    '<w:p><w:ins w:id="1" w:author="Jerry Garcia" w:date="2026-01-01T00:00:00Z">' +
    '<w:r><w:t>the date is August 14</w:t></w:r></w:ins></w:p>';

  const out = wrapTracked(jerrysInsertion, 'del', 'Abhik Roy', 1000);

  assert.ok(out, 'a block carrying tracked changes is handled rather than refused');
  // The deletion sits inside the insertion, which is what Word writes for
  // text one person added and another then removed.
  assert.match(out, /<w:ins [^>]*w:author="Jerry Garcia"[^>]*><w:del [^>]*w:author="Abhik Roy"/);
  // Deleted text has to live in w:delText or the reader treats the struck
  // through words as still present in the document.
  assert.match(out, /<w:delText>the date is August 14<\/w:delText>/);
  assert.ok(!/<w:t>/.test(out), 'no run is left claiming to be ordinary text');
});

test('a paragraph mark that already carries a revision does not collect a second', () => {
  const marked =
    '<w:p><w:pPr><w:rPr><w:ins w:id="2" w:author="Jerry Garcia" w:date="2026-01-01T00:00:00Z"/></w:rPr></w:pPr>' +
    '<w:r><w:t>a line</w:t></w:r></w:p>';

  const out = wrapTracked(marked, 'del', 'Abhik Roy', 1000);
  const pPr = out.slice(0, out.indexOf('</w:pPr>'));

  assert.equal((pPr.match(/<w:(?:ins|del)\b/g) || []).length, 1,
    'two flags on one paragraph mark is not a stronger claim, it is markup no reader accepts');
  assert.match(pPr, /w:author="Jerry Garcia"/);
});

test('text already recorded as deleted is left as it stands', () => {
  const alreadyGone =
    '<w:p><w:del w:id="3" w:author="Jerry Garcia" w:date="2026-01-01T00:00:00Z">' +
    '<w:r><w:delText>an old line</w:delText></w:r></w:del></w:p>';

  const out = wrapTracked(alreadyGone, 'del', 'Abhik Roy', 1000);

  assert.equal((out.match(/<w:del [^>]*w:author="Abhik Roy"[^>]*>(?!<\/)/g) || []).length, 0,
    'nothing is deleted twice');
  assert.match(out, /<w:delText>an old line<\/w:delText>/);
});

test('external review round trip: send a copy, import the returned file, see the diff', () => {
  const root = tmp('review');
  const ws = new Workspace(root);
  const src = path.join(root, 'proposal.docx');
  fs.writeFileSync(src, makeDocx(['Scope', 'Budget line', 'Timeline']));
  const docId = ws.addDocument(src, { author: 'Abhik' });

  // v0.0.2 goes out to the client as a clean copy.
  fs.writeFileSync(ws.workingPath(docId, 'main'), makeDocx(['Scope', 'Budget line', 'Timeline, revised']));
  const sent = ws.commitWorkingFile(docId, { author: 'Abhik' });
  const outPath = path.join(root, 'sent-to-client.docx');
  ws.exportVersion(docId, sent.id, outPath);

  // Work continues at home; main moves past what the client holds.
  fs.writeFileSync(ws.workingPath(docId, 'main'), makeDocx(['Scope, expanded', 'Budget line', 'Timeline, revised']));
  ws.commitWorkingFile(docId, { author: 'Abhik' });

  // The client's marked up file comes back by email.
  const returned = path.join(root, 'from-client.docx');
  const zip = new AdmZip(fs.readFileSync(outPath));
  zip.updateFile('word/document.xml', Buffer.from(
    zip.readAsText('word/document.xml').replace('>Budget line<', '>Budget line, doubled<'), 'utf8'));
  fs.writeFileSync(returned, zip.toBuffer());

  const { commit, branch } = ws.importReturnedCopy(docId, returned, { fromCommitId: sent.id, from: 'Acme Client' });
  assert.equal(branch, 'review-acme-client');
  assert.equal(commit.parents[0], sent.id, 'the review branch grows from the version that was sent');

  // Compare against the sent version shows exactly the client's change.
  const cmp = ws.compare(docId, sent.id, commit.id);
  const edited = cmp.rows.filter(r => r.type === 'edited');
  assert.equal(edited.length, 1, 'one paragraph changed');
  assert.ok(edited[0].segments.some(s => s.op === 'ins' && s.text.includes('doubled')));

  // Merging folds the client's edit in beside the home edits, cleanly,
  // because they touched different paragraphs.
  const { conflicts } = ws.merge(docId, branch, 'main', { author: 'Abhik' });
  assert.equal(conflicts.length, 0);
  const store = ws.store(docId);
  const texts = readDocx(store.getObject(store.commits()[store.refs().branches.main].blob))
    .blocks.map(b => b.text);
  assert.ok(texts.includes('Scope, expanded'));
  assert.ok(texts.includes('Budget line, doubled'));
});

test('presence heartbeats show who is editing, and stale ones age out', async () => {
  const { writePresence, readPresence, clearPresence } = await import('../src/engine/sync.js');
  const shared = tmp('presence');
  const a = new Workspace(tmp('pa'));
  a.setConfig({ ...a.config(), author: 'Abhik', syncFolder: shared });
  const b = new Workspace(tmp('pb'));
  b.setConfig({ ...b.config(), author: 'Priya', syncFolder: shared });

  assert.ok(writePresence(a, 'doc42'), 'a heartbeat lands in the folder');
  const seenByB = readPresence(b);
  assert.equal(seenByB.length, 1);
  assert.equal(seenByB[0].author, 'Abhik');
  assert.equal(seenByB[0].docId, 'doc42');
  assert.equal(readPresence(a).length, 0, 'no one sees their own heartbeat');

  // A crashed machine leaves a file behind; it ages out instead of haunting.
  const ghost = { docId: 'doc42', author: 'Carlos', action: 'editing', ts: Date.now() - 10 * 60000 };
  fs.writeFileSync(path.join(shared, 'presence.doc42.carlos.json'), JSON.stringify(ghost));
  assert.equal(readPresence(b).length, 1, 'the stale heartbeat is ignored');

  clearPresence(a, 'doc42');
  assert.equal(readPresence(b).length, 0, 'a clean exit removes the heartbeat');
});
