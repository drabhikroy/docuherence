// engine.test.js
// Exercises every engine layer, ending with a full two person collaboration
// round trip across two separate workspaces through a shared sync folder.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import AdmZip from 'adm-zip';
import zlib from 'node:zlib';
import { readDocx, makeDocx, splitBody, blockText, buildDocx } from '../src/engine/docx.js';
import { myersDiff, wordDiff, compareBlocks } from '../src/engine/diff.js';
import { merge3 } from '../src/engine/merge.js';
import { Workspace } from '../src/engine/repo.js';
import { exportBundle, importBundle, inspectBundle } from '../src/engine/bundle.js';
import { pushToSyncFolder, pullFromSyncFolder } from '../src/engine/sync.js';

function tmp(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `plm-${name}-`));
}

test('docx roundtrip preserves paragraph text', () => {
  const buf = makeDocx(['Alpha', 'Beta & Gamma', 'Delta <tagged>']);
  const doc = readDocx(buf);
  assert.deepEqual(doc.blocks.map(b => b.text), ['Alpha', 'Beta & Gamma', 'Delta <tagged>']);
});

test('splitBody keeps nested paragraphs inside tables', () => {
  const body =
    '<w:p><w:r><w:t>Before</w:t></w:r></w:p>' +
    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cell A</w:t></w:r></w:p></w:tc>' +
    '<w:tc><w:p><w:r><w:t>Cell B</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
    '<w:p/><w:sectPr/>';
  const blocks = splitBody(body);
  assert.equal(blocks.length, 4);
  assert.ok(blocks[1].startsWith('<w:tbl'));
  assert.equal(blockText(blocks[1]), 'Cell A Cell B');
});

test('buildDocx swaps the body and stays readable', () => {
  const doc = readDocx(makeDocx(['One', 'Two']));
  const out = buildDocx(doc, [doc.blocks[1].xml, doc.blocks[0].xml]);
  const again = readDocx(out);
  assert.deepEqual(again.blocks.map(b => b.text), ['Two', 'One']);
});

test('markup between paragraphs survives being put back together', () => {
  // A bookmark spanning several paragraphs leaves its markers between them.
  // They are not blocks and carry no text, but a rebuild must keep them or
  // the bookmark, and every cross reference to it, is lost.
  const zip = new AdmZip(makeDocx(['One', 'Two']));
  const xml = zip.readAsText('word/document.xml').replace(
    '<w:p><w:r><w:t xml:space="preserve">Two</w:t></w:r></w:p>',
    '<w:bookmarkStart w:id="0" w:name="chapter"/>'
    + '<w:p><w:r><w:t xml:space="preserve">Two</w:t></w:r></w:p>'
    + '<w:bookmarkEnd w:id="0"/>');
  zip.updateFile('word/document.xml', Buffer.from(xml, 'utf8'));

  const doc = readDocx(zip.toBuffer());
  const rebuilt = buildDocx(doc, doc.blocks.map(b => b.xml));
  const out = new AdmZip(rebuilt).readAsText('word/document.xml');

  assert.ok(out.includes('w:name="chapter"'), 'the bookmark start is still there');
  assert.ok(out.includes('<w:bookmarkEnd'), 'so is its end');
  assert.deepEqual(readDocx(rebuilt).blocks.map(b => b.text), ['One', 'Two'],
    'and the paragraphs are untouched');
});

test('markup before the first paragraph survives as well', () => {
  const zip = new AdmZip(makeDocx(['One']));
  const xml = zip.readAsText('word/document.xml')
    .replace('<w:body>', '<w:body><w:bookmarkStart w:id="1" w:name="top"/>');
  zip.updateFile('word/document.xml', Buffer.from(xml, 'utf8'));

  const doc = readDocx(zip.toBuffer());
  const out = new AdmZip(buildDocx(doc, doc.blocks.map(b => b.xml)))
    .readAsText('word/document.xml');

  // It has no block to follow, so it rejoins the body opening tag.
  assert.ok(out.includes('w:name="top"'));
});

test('myersDiff produces a minimal script on a known case', () => {
  const script = myersDiff(['a', 'b', 'c', 'a', 'b', 'b', 'a'], ['c', 'b', 'a', 'b', 'a', 'c']);
  const rebuilt = script.filter(s => s.op !== 'del')
    .map(s => (s.op === 'eq' ? ['a','b','c','a','b','b','a'][s.a] : ['c','b','a','b','a','c'][s.b]));
  assert.deepEqual(rebuilt, ['c', 'b', 'a', 'b', 'a', 'c']);
  const edits = script.filter(s => s.op !== 'eq').length;
  assert.equal(edits, 5);
});

test('wordDiff isolates the changed words', () => {
  const segs = wordDiff('the quick brown fox', 'the slow brown fox');
  assert.ok(segs.some(s => s.op === 'del' && s.text.includes('quick')));
  assert.ok(segs.some(s => s.op === 'ins' && s.text.includes('slow')));
  assert.ok(segs.some(s => s.op === 'eq' && s.text.includes('brown')));
});

test('compareBlocks classifies edits, inserts, deletes, and moves', () => {
  const oldB = ['Title', 'Methods section here', 'Results follow', 'Closing remarks'].map(t => ({ text: t }));
  const newB = ['Title', 'Results follow', 'Methods section here now expanded', 'Appendix', 'Closing remarks'].map(t => ({ text: t }));
  const { rows, stats } = compareBlocks(oldB, newB);
  assert.ok(stats.edited >= 1);
  assert.ok(stats.inserted >= 1);
  const edited = rows.find(r => r.type === 'edited');
  assert.ok(edited.segments.some(s => s.op === 'ins' && s.text.includes('expanded')));
});

test('compareBlocks flags a verbatim relocation as a move', () => {
  const oldB = ['A', 'Moving paragraph body', 'B', 'C'].map(t => ({ text: t }));
  const newB = ['A', 'B', 'C', 'Moving paragraph body'].map(t => ({ text: t }));
  const { rows, stats } = compareBlocks(oldB, newB);
  assert.equal(stats.moved, 1);
  assert.ok(rows.some(r => r.type === 'movedTo'));
  assert.ok(rows.some(r => r.type === 'movedFrom'));
});

test('merge3 takes single sided changes silently', () => {
  const base = ['One', 'Two', 'Three'].map(t => ({ text: t, xml: t }));
  const ours = ['One', 'Two edited', 'Three'].map(t => ({ text: t, xml: t }));
  const theirs = ['One', 'Two', 'Three', 'Four'].map(t => ({ text: t, xml: t }));
  const { merged, conflicts } = merge3(base, ours, theirs);
  assert.equal(conflicts.length, 0);
  assert.deepEqual(merged.map(b => b.text), ['One', 'Two edited', 'Three', 'Four']);
});

test('merge3 flags a genuine conflict and keeps both readings', () => {
  const base = ['One', 'Two', 'Three'].map(t => ({ text: t, xml: t }));
  const ours = ['One', 'Two rewritten by us', 'Three'].map(t => ({ text: t, xml: t }));
  const theirs = ['One', 'Two rewritten by them', 'Three'].map(t => ({ text: t, xml: t }));
  const { merged, conflicts } = merge3(base, ours, theirs);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(conflicts[0].ours.map(b => b.text), ['Two rewritten by us']);
  assert.deepEqual(conflicts[0].theirs.map(b => b.text), ['Two rewritten by them']);
  assert.equal(merged.filter(m => !m.conflict).length, 2);
});

test('merge3 treats identical changes on both sides as one change', () => {
  const base = ['One', 'Two'].map(t => ({ text: t, xml: t }));
  const both = ['One fixed', 'Two'].map(t => ({ text: t, xml: t }));
  const { merged, conflicts } = merge3(base, both, both);
  assert.equal(conflicts.length, 0);
  assert.deepEqual(merged.map(b => b.text), ['One fixed', 'Two']);
});

test('workspace lifecycle: add, save, name, revert, publish', () => {
  const root = tmp('life');
  const ws = new Workspace(root);
  const src = path.join(root, 'draft.docx');
  fs.writeFileSync(src, makeDocx(['Report title', 'First findings']));
  const docId = ws.addDocument(src, { author: 'abhik' });

  // Simulate a save in Word by rewriting the working copy.
  const wp = ws.workingPath(docId, 'main');
  fs.writeFileSync(wp, makeDocx(['Report title', 'First findings, revised']));
  const v2 = ws.commitWorkingFile(docId, { author: 'abhik' });
  assert.equal(v2.label, 'v0.0.2');

  // An unchanged save must not create a version.
  assert.equal(ws.commitWorkingFile(docId), null);

  ws.nameVersion(docId, v2.id, 'Board draft');
  const store = ws.store(docId);
  assert.equal(store.commits()[v2.id].name, 'Board draft');

  const log = store.branchLog('main');
  const first = log[log.length - 1];
  const v3 = ws.revert(docId, first.id, { author: 'abhik' });
  assert.equal(store.commits()[v3.id].blob, store.commits()[first.id].blob);
  const reverted = readDocx(fs.readFileSync(wp));
  assert.deepEqual(reverted.blocks.map(b => b.text), ['Report title', 'First findings']);

  const pub = ws.publish(docId, { author: 'abhik' });
  assert.equal(pub.label, 'v1.0');
  assert.equal(pub.published, true);
});

test('branch, edit both sides, merge cleanly', () => {
  const root = tmp('branch');
  const ws = new Workspace(root);
  const src = path.join(root, 'paper.docx');
  fs.writeFileSync(src, makeDocx(['Intro', 'Methods', 'Results']));
  const docId = ws.addDocument(src, { author: 'abhik' });

  ws.branch(docId, 'methods-pass');
  fs.writeFileSync(ws.workingPath(docId, 'methods-pass'), makeDocx(['Intro', 'Methods, tightened', 'Results']));
  ws.commitWorkingFile(docId, { author: 'abhik' });

  ws.checkout(docId, 'main');
  fs.writeFileSync(ws.workingPath(docId, 'main'), makeDocx(['Intro', 'Methods', 'Results', 'Discussion']));
  ws.commitWorkingFile(docId, { author: 'abhik' });

  const { commit, conflicts } = ws.merge(docId, 'methods-pass', 'main', { author: 'abhik' });
  assert.equal(conflicts.length, 0);
  assert.equal(commit.parents.length, 2);
  const store = ws.store(docId);
  const mergedDoc = readDocx(store.getObject(commit.blob));
  assert.deepEqual(mergedDoc.blocks.map(b => b.text), ['Intro', 'Methods, tightened', 'Results', 'Discussion']);
});

test('conflicting merge keeps both readings as native tracked changes', () => {
  const root = tmp('conflict');
  const ws = new Workspace(root);
  const src = path.join(root, 'contract.docx');
  fs.writeFileSync(src, makeDocx(['Clause 1', 'Clause 2', 'Clause 3']));
  const docId = ws.addDocument(src, { author: 'abhik' });

  ws.branch(docId, 'counsel');
  fs.writeFileSync(ws.workingPath(docId, 'counsel'), makeDocx(['Clause 1', 'Clause 2 per counsel', 'Clause 3']));
  ws.commitWorkingFile(docId, { author: 'counsel' });

  ws.checkout(docId, 'main');
  fs.writeFileSync(ws.workingPath(docId, 'main'), makeDocx(['Clause 1', 'Clause 2 per owner', 'Clause 3']));
  ws.commitWorkingFile(docId, { author: 'abhik' });

  const { commit, conflicts } = ws.merge(docId, 'counsel', 'main', { author: 'abhik' });
  assert.equal(conflicts.length, 1);
  const store = ws.store(docId);
  const mergedDoc = readDocx(store.getObject(commit.blob));
  const texts = mergedDoc.blocks.map(b => b.text);
  const xml = mergedDoc.blocks.map(b => b.xml).join('');

  // The clause is rebuilt once with only the disputed word marked, rather
  // than struck out whole and written again underneath. Reading the blocks
  // back as plain text runs the struck word straight into the added one, so
  // this asks the markup which word belongs to whom rather than asking the
  // text, which can no longer tell them apart.
  assert.equal(mergedDoc.blocks.length, 3, 'the clause was rebuilt, not duplicated');
  assert.equal(texts.filter(t => t.includes('Clause 2 per')).length, 1,
    'the words both sides agree on are written once');
  assert.match(xml, /<w:delText[^>]*>owner<\/w:delText>/, 'this side word is struck out');
  assert.match(xml, /<w:ins\b[\s\S]*?<w:t[^>]*>counsel<\/w:t>/, 'the incoming word is added');

  // The two readings arrive as Word revision marks attributed to their
  // authors, ready for Word's own Accept and Reject buttons.
  assert.ok(xml.includes('<w:del '), 'this branch reading is a tracked deletion');
  assert.ok(xml.includes('<w:ins '), 'the incoming reading is a tracked insertion');
  assert.ok(xml.includes('w:author="abhik"'), 'the deletion carries its author');
  assert.ok(xml.includes('w:author="counsel"'), 'the insertion carries its author');
  assert.ok(xml.includes('<w:delText'), 'deleted text lives in w:delText');
  assert.ok(!texts.some(t => t.startsWith('[Conflict:')), 'no marker paragraphs remain');
});

test('bundle export, inspect, and import into a second workspace', () => {
  const rootA = tmp('wsA'), rootB = tmp('wsB');
  const wsA = new Workspace(rootA), wsB = new Workspace(rootB);
  wsA.setConfig({ ...wsA.config(), author: 'Abhik' });
  wsB.setConfig({ ...wsB.config(), author: 'Priya' });

  const src = path.join(rootA, 'grant.docx');
  fs.writeFileSync(src, makeDocx(['Specific goals', 'Approach']));
  const docId = wsA.addDocument(src, { author: 'Abhik' });

  const bundlePath = path.join(rootA, 'grant.docu');
  exportBundle(wsA, docId, bundlePath, { author: 'Abhik' });
  const info = inspectBundle(bundlePath);
  assert.equal(info.manifest.title, 'grant');
  assert.equal(info.commitCount, 1);

  const res = importBundle(wsB, bundlePath);
  assert.equal(res.created, true);
  assert.equal(res.docId, docId);
  const docs = wsB.listDocuments();
  assert.equal(docs.length, 1);
  assert.equal(docs[0].title, 'grant');
});

test('two person round trip through a sync folder ends in one merged version', () => {
  const rootA = tmp('syncA'), rootB = tmp('syncB'), shared = tmp('shared');
  const wsA = new Workspace(rootA), wsB = new Workspace(rootB);
  wsA.setConfig({ ...wsA.config(), author: 'Abhik', syncFolder: shared });
  wsB.setConfig({ ...wsB.config(), author: 'Priya', syncFolder: shared });

  // Abhik starts the document and pushes.
  const src = path.join(rootA, 'ms.docx');
  fs.writeFileSync(src, makeDocx(['Abstract', 'Body', 'References']));
  const docId = wsA.addDocument(src, { author: 'Abhik' });
  pushToSyncFolder(wsA, docId);

  // Priya pulls, gets the document, edits her copy, pushes back.
  const gotB = pullFromSyncFolder(wsB);
  assert.equal(gotB.length, 1);
  wsB.checkout(docId, 'main');
  fs.writeFileSync(wsB.workingPath(docId, 'main'), makeDocx(['Abstract', 'Body with Priya edits', 'References']));
  wsB.commitWorkingFile(docId, { author: 'Priya' });
  pushToSyncFolder(wsB, docId);

  // Meanwhile Abhik also edits a different paragraph on his machine.
  fs.writeFileSync(wsA.workingPath(docId, 'main'), makeDocx(['Abstract, sharpened', 'Body', 'References']));
  wsA.commitWorkingFile(docId, { author: 'Abhik' });

  // Abhik pulls: Priya's main arrives as priya/main beside his own.
  const gotA = pullFromSyncFolder(wsA);
  assert.equal(gotA.length, 1);
  const refsA = wsA.store(docId).refs();
  assert.ok(refsA.branches['priya/main'], 'expected a priya/main branch, got ' + Object.keys(refsA.branches).join(', '));

  // Both edited different paragraphs, so the merge is clean.
  const { commit, conflicts } = wsA.merge(docId, 'priya/main', 'main', { author: 'Abhik' });
  assert.equal(conflicts.length, 0);
  const mergedDoc = readDocx(wsA.store(docId).getObject(commit.blob));
  assert.deepEqual(mergedDoc.blocks.map(b => b.text),
    ['Abstract, sharpened', 'Body with Priya edits', 'References']);

  // A second pull with nothing new imports nothing.
  assert.equal(pullFromSyncFolder(wsA).length, 0);
});

test('work that only moves forward reaches the other person without combining', () => {
  const rootA = tmp('ffA'), rootB = tmp('ffB'), shared = tmp('ffShared');
  const wsA = new Workspace(rootA), wsB = new Workspace(rootB);
  wsA.setConfig({ ...wsA.config(), author: 'Abhik', syncFolder: shared });
  wsB.setConfig({ ...wsB.config(), author: 'Priya', syncFolder: shared });

  const src = path.join(rootA, 'notes.docx');
  fs.writeFileSync(src, makeDocx(['A first line']));
  const docId = wsA.addDocument(src, { author: 'Abhik' });
  pushToSyncFolder(wsA, docId);
  pullFromSyncFolder(wsB);

  // Abhik writes more. Priya has changed nothing at all, so there is no
  // disagreement here and nothing for her to settle.
  fs.writeFileSync(wsA.workingPath(docId, 'main'), makeDocx(['A first line', 'And a second']));
  wsA.commitWorkingFile(docId, { author: 'Abhik' });
  pushToSyncFolder(wsA, docId);
  pullFromSyncFolder(wsB);

  // His work arrives on the shared main rather than as a copy of its own, so
  // two people who agree about everything never have to combine before either
  // can read the other.
  assert.deepEqual(Object.keys(wsB.store(docId).refs().branches), ['main'],
    'no second copy is invented where there was no disagreement');

  // And the file she opens holds it, without her asking for anything.
  wsB.checkout(docId, 'main');
  const onScreen = readDocx(fs.readFileSync(wsB.workingPath(docId, 'main')));
  assert.deepEqual(onScreen.blocks.map(b => b.text), ['A first line', 'And a second']);
});

test('a real disagreement still arrives as a copy of its own', () => {
  const rootA = tmp('dvA'), rootB = tmp('dvB'), shared = tmp('dvShared');
  const wsA = new Workspace(rootA), wsB = new Workspace(rootB);
  wsA.setConfig({ ...wsA.config(), author: 'Abhik', syncFolder: shared });
  wsB.setConfig({ ...wsB.config(), author: 'Priya', syncFolder: shared });

  const src = path.join(rootA, 'notes.docx');
  fs.writeFileSync(src, makeDocx(['Shared opening']));
  const docId = wsA.addDocument(src, { author: 'Abhik' });
  pushToSyncFolder(wsA, docId);
  pullFromSyncFolder(wsB);

  // Both write from the same starting point, which is a genuine fork.
  wsB.checkout(docId, 'main');
  fs.writeFileSync(wsB.workingPath(docId, 'main'), makeDocx(['Priya rewrote the opening']));
  wsB.commitWorkingFile(docId, { author: 'Priya' });
  pushToSyncFolder(wsB, docId);

  fs.writeFileSync(wsA.workingPath(docId, 'main'), makeDocx(['Abhik rewrote the opening']));
  wsA.commitWorkingFile(docId, { author: 'Abhik' });
  pullFromSyncFolder(wsA);

  assert.ok(wsA.store(docId).refs().branches['priya/main'],
    'her reading is kept beside his rather than overwriting it');
});

test('a bundle cannot choose where on this machine its files land', () => {
  // A bundle is a file somebody else wrote, and the automatic pull imports
  // every one it finds in the shared folder without anyone asking. The id it
  // claims for its document becomes a folder name here, so an id that climbs
  // out of the workspace would put files wherever it pointed.
  const rootA = tmp('hostA'), rootB = tmp('hostB');
  const wsA = new Workspace(rootA), wsB = new Workspace(rootB);
  const src = path.join(rootA, 'x.docx');
  fs.writeFileSync(src, makeDocx(['One']));
  const docId = wsA.addDocument(src, { author: 'Abhik' });
  const bundlePath = path.join(rootA, 'x.docu');
  exportBundle(wsA, docId, bundlePath, { author: 'Abhik' });

  const escapeTo = path.join(os.tmpdir(), `plm-escaped-${Date.now()}`);
  const zip = new AdmZip(bundlePath);
  const manifest = JSON.parse(zip.readAsText('manifest.json'));
  manifest.docId = path.relative(path.join(rootB, 'repos'), escapeTo);
  zip.updateFile('manifest.json', Buffer.from(JSON.stringify(manifest)));
  const hostile = path.join(rootA, 'hostile.docu');
  zip.writeZip(hostile);

  assert.throws(() => importBundle(wsB, hostile), /not allowed/);
  assert.ok(!fs.existsSync(escapeTo), 'nothing was written outside the workspace');
});

test('a save from an editor is recorded with the message the caller gives', async () => {
  // The main process names the editor in use ("Saved in LibreOffice") and
  // passes it down to be recorded. Nothing else checks that it arrives.
  // Called directly rather than through the file watcher, because watch
  // events are timed differently on each operating system.
  const { recordSave } = await import('../src/engine/sync.js');
  const root = tmp('label');
  const ws = new Workspace(root);
  const src = path.join(root, 'x.docx');
  fs.writeFileSync(src, makeDocx(['One']));
  const docId = ws.addDocument(src, { author: 'Abhik' });
  ws.checkout(docId, 'main');
  fs.writeFileSync(ws.workingPath(docId, 'main'), makeDocx(['One', 'Two']));

  let announced = null;
  const c = recordSave(ws, docId, {
    author: 'Abhik', message: 'Saved in LibreOffice', onVersion: (v) => { announced = v; },
  });
  assert.ok(c, 'the save was recorded');
  assert.equal(c.message, 'Saved in LibreOffice');
  assert.equal(announced && announced.id, c.id, 'and announced');
});

test('a save with no message given names no particular editor', () => {
  // Stored messages are read by every collaborator, so the default must not
  // name one editor or address the reader as "you".
  const root = tmp('default-label');
  const ws = new Workspace(root);
  const src = path.join(root, 'x.docx');
  fs.writeFileSync(src, makeDocx(['One']));
  const docId = ws.addDocument(src, { author: 'Abhik' });
  fs.writeFileSync(ws.workingPath(docId, 'main'), makeDocx(['One', 'Two']));
  const c = ws.commitWorkingFile(docId, { author: 'Abhik' });
  assert.equal(c.message, 'Saved in an editor');
});

test('a bundle whose contents would expand past any real document is refused unread', async () => {
  // Sizes come from the zip directory, so the check happens before anything is
  // unpacked. Building a genuinely huge file here would cost the test suite
  // gigabytes, so the directory is described instead.
  const { refuseOversized } = await import('../src/engine/bundle.js');
  const fakeZip = (entries) => ({ getEntries: () => entries.map(([entryName, size]) => ({ entryName, header: { size } })) });

  assert.doesNotThrow(() => refuseOversized(fakeZip([
    ['manifest.json', 2000], ['commits.json', 50000], ['objects/abc.gz', 20 * 1024 * 1024],
  ])), 'an ordinary bundle is accepted');
  assert.throws(() => refuseOversized(fakeZip([['commits.json', 200 * 1024 * 1024]])),
    /larger than any document/, 'a history file far beyond any real one');
  assert.throws(() => refuseOversized(fakeZip([['objects/abc.gz', 2 * 1024 * 1024 * 1024]])),
    /larger than any document/, 'a single version of two gigabytes');
});

test('a version whose content does not match its fingerprint is not imported', () => {
  // Versions are filed under the fingerprint of what they hold. A bundle
  // could otherwise file one document's content under another's name.
  const rootA = tmp('forgeA'), rootB = tmp('forgeB');
  const wsA = new Workspace(rootA), wsB = new Workspace(rootB);
  const src = path.join(rootA, 'x.docx');
  fs.writeFileSync(src, makeDocx(['Genuine']));
  const docId = wsA.addDocument(src, { author: 'Abhik' });
  const bundlePath = path.join(rootA, 'x.docu');
  exportBundle(wsA, docId, bundlePath, { author: 'Abhik' });

  const zip = new AdmZip(bundlePath);
  const entry = zip.getEntries().find(e => e.entryName.startsWith('objects/'));
  const hash = path.basename(entry.entryName, '.gz');
  zip.updateFile(entry.entryName, zlib.gzipSync(makeDocx(['Something else entirely'])));
  const forged = path.join(rootA, 'forged.docu');
  zip.writeZip(forged);

  // With its only version's content refused, the bundle carries nothing that
  // could be opened, so the whole import is refused rather than leaving a
  // document behind whose one version cannot be read.
  assert.throws(() => importBundle(wsB, forged), /missing part of its history/);
  assert.equal(wsB.store(docId).hasObject(hash), false,
    'the mismatched content was not stored under the fingerprint it claimed');
  assert.equal(fs.existsSync(path.join(rootB, 'repos', docId)), false,
    'no half imported document was left behind');
});

test('a document id that could climb out of the workspace is refused everywhere', () => {
  const ws = new Workspace(tmp('ids'));
  for (const bad of ['../elsewhere', '..', 'a/b', '']) {
    assert.throws(() => ws.store(bad), /Not a document id/, JSON.stringify(bad));
  }
  assert.doesNotThrow(() => ws.store('3f9a2c1e'));
});

test('import of a corrupt working save is refused', () => {
  const root = tmp('corrupt');
  const ws = new Workspace(root);
  const src = path.join(root, 'x.docx');
  fs.writeFileSync(src, makeDocx(['Hello']));
  const docId = ws.addDocument(src);
  fs.writeFileSync(ws.workingPath(docId, 'main'), Buffer.from('not a zip at all'));
  assert.throws(() => ws.commitWorkingFile(docId));
});

test('arriving work lands marked as a review, with only the changed words touched', () => {
  const root = tmp('marked');
  const ws = new Workspace(root);
  const src = path.join(root, 'notes.docx');
  const base = ['An opening line', 'Live concerts were central to the identity', 'A closing line'];
  fs.writeFileSync(src, makeDocx(base));
  const docId = ws.addDocument(src, { author: 'Abhik' });
  const was = ws.store(docId).refs().branches.main;

  // A collaborator's version, as it would arrive through the folder.
  const store = ws.store(docId);
  const theirs = [...base];
  theirs[1] = 'Live concerts were the primary identity mechanism';
  store.addCommit({
    blob: store.putObject(makeDocx(theirs)),
    parents: [was], branch: 'main', author: 'Priya', message: 'Arrived by sync',
  });

  const p = ws.checkoutShowingChanges(docId, 'main', was);
  const blocks = readDocx(fs.readFileSync(p)).blocks;
  const xml = blocks.map(b => b.xml).join('');

  // Three paragraphs, not six: the rewritten one appears once with the
  // difference inside it rather than struck out whole and repeated.
  assert.equal(blocks.length, 3, 'nothing is doubled');
  assert.ok(xml.includes('w:author="Priya"'), 'the marks carry her name');
  assert.ok(xml.includes('<w:delText'), 'her removed words are struck through');
  assert.ok(/<w:ins\s/.test(xml), 'her new words are marked as added');
  // The paragraphs she never touched carry no marks at all.
  assert.ok(!/<w:(?:ins|del)\s/.test(blocks[0].xml), 'the opening is left alone');
  assert.ok(!/<w:(?:ins|del)\s/.test(blocks[2].xml), 'the closing is left alone');

  // The marked file is this application's doing, not the person's, so it must
  // neither look like unsaved work nor record itself as a version.
  assert.equal(ws.commitWorkingFile(docId, { author: 'Abhik' }), null,
    'the marks do not become a version of their own');
});
