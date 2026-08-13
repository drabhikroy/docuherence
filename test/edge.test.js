// edge.test.js
// The uncomfortable cases: same point insertions, formatting heavy XML,
// foreign fragment sanitizing, well formedness of merged output, large
// document performance, and repeated sync pushes.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { readDocx, makeDocx, sanitizeForeignBlock, shadeBlock, blockText } from '../src/engine/docx.js';
import { merge3 } from '../src/engine/merge.js';
import { compareBlocks, myersDiff } from '../src/engine/diff.js';
import { Workspace } from '../src/engine/repo.js';
import { pushToSyncFolder } from '../src/engine/sync.js';
import AdmZip from 'adm-zip';

function tmp(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `plm-${name}-`));
}

test('both sides inserting different text at the same point is a conflict', () => {
  const base = ['One', 'Two'].map(t => ({ text: t, xml: t }));
  const ours = ['One', 'Ours addition', 'Two'].map(t => ({ text: t, xml: t }));
  const theirs = ['One', 'Theirs addition', 'Two'].map(t => ({ text: t, xml: t }));
  const { conflicts } = merge3(base, ours, theirs);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(conflicts[0].ours.map(b => b.text), ['Ours addition']);
  assert.deepEqual(conflicts[0].theirs.map(b => b.text), ['Theirs addition']);
});

test('both sides appending different text at the end is a conflict', () => {
  const base = ['One'].map(t => ({ text: t, xml: t }));
  const ours = ['One', 'Ours ending'].map(t => ({ text: t, xml: t }));
  const theirs = ['One', 'Theirs ending'].map(t => ({ text: t, xml: t }));
  const { conflicts } = merge3(base, ours, theirs);
  assert.equal(conflicts.length, 1);
});

test('delete on one side and edit on the other side of the same paragraph conflicts', () => {
  const base = ['Keep', 'Contested', 'Keep too'].map(t => ({ text: t, xml: t }));
  const ours = ['Keep', 'Keep too'].map(t => ({ text: t, xml: t }));
  const theirs = ['Keep', 'Contested but rewritten', 'Keep too'].map(t => ({ text: t, xml: t }));
  const { conflicts } = merge3(base, ours, theirs);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(conflicts[0].ours.map(b => b.text), []);
});

test('unicode and entity heavy text survives the whole pipeline', () => {
  const texts = ['Café résumé naïve', 'Symbols & <angles> "quotes"', 'Emoji 🎯 and CJK 文字'];
  const doc = readDocx(makeDocx(texts));
  assert.deepEqual(doc.blocks.map(b => b.text), texts);
});

test('sanitizeForeignBlock strips drawings and unwraps hyperlinks', () => {
  const xml = '<w:p><w:r><w:drawing><wp:inline>bytes</wp:inline></w:drawing></w:r>' +
              '<w:hyperlink r:id="rId9"><w:r><w:t>link text</w:t></w:r></w:hyperlink>' +
              '<w:r><w:t>plain</w:t></w:r></w:p>';
  const clean = sanitizeForeignBlock(xml);
  assert.ok(!clean.includes('w:drawing'));
  assert.ok(!clean.includes('w:hyperlink'));
  assert.ok(clean.includes('link text'));
  assert.ok(clean.includes('plain'));
});

test('shadeBlock injects shading whether or not pPr exists', () => {
  const bare = '<w:p><w:r><w:t>x</w:t></w:r></w:p>';
  const withPr = '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>x</w:t></w:r></w:p>';
  assert.ok(shadeBlock(bare, 'FFEEEE').includes('<w:pPr><w:shd'));
  const shaded = shadeBlock(withPr, 'FFEEEE');
  assert.ok(shaded.includes('<w:shd'));
  assert.ok(shaded.includes('w:jc'));
});

test('a conflicted merge still yields well formed XML that Word can open', () => {
  const root = tmp('wf');
  const ws = new Workspace(root);
  const src = path.join(root, 'doc.docx');
  fs.writeFileSync(src, makeDocx(['A', 'B', 'C']));
  const docId = ws.addDocument(src);
  ws.branch(docId, 'side');
  fs.writeFileSync(ws.workingPath(docId, 'side'), makeDocx(['A', 'B side', 'C']));
  ws.commitWorkingFile(docId, { author: 'x' });
  ws.checkout(docId, 'main');
  fs.writeFileSync(ws.workingPath(docId, 'main'), makeDocx(['A', 'B main', 'C']));
  ws.commitWorkingFile(docId, { author: 'y' });
  const { commit } = ws.merge(docId, 'side', 'main');
  const buf = ws.store(docId).getObject(commit.blob);
  const zip = new AdmZip(buf);
  const xml = zip.readAsText('word/document.xml');
  const xmlPath = path.join(root, 'check.xml');
  fs.writeFileSync(xmlPath, xml);
  // Python's parser is strict about well formedness, a good external judge.
  execFileSync('python3', ['-c',
    `import xml.dom.minidom, sys; xml.dom.minidom.parse(sys.argv[1])`, xmlPath]);
  assert.ok(xml.includes('<w:ins ') && xml.includes('<w:del '));
});

test('formatting only paragraphs with identical text pass through as equal', () => {
  const a = [{ text: 'Hello', xml: '<w:p><w:r><w:t>Hello</w:t></w:r></w:p>' }];
  const b = [{ text: 'Hello', xml: '<w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Hello</w:t></w:r></w:p>' }];
  const { rows, stats } = compareBlocks(a, b);
  assert.equal(rows[0].type, 'same');
  assert.equal(stats.edited + stats.inserted + stats.deleted, 0);
});

test('diff stays fast on a large document', () => {
  const n = 3000;
  const a = Array.from({ length: n }, (_, i) => `Paragraph number ${i} with steady content`);
  const b = a.slice();
  b[42] = 'Paragraph forty two rewritten in place';
  b.splice(1500, 0, 'A brand new paragraph in the middle');
  b.splice(2800, 5);
  const t0 = process.hrtime.bigint();
  const script = myersDiff(a, b);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(script.length > 0);
  assert.ok(ms < 2000, `diff took ${ms}ms`);
});

test('repeated pushes replace the previous bundle instead of piling up', () => {
  const root = tmp('push'), shared = tmp('sh');
  const ws = new Workspace(root);
  ws.setConfig({ ...ws.config(), author: 'Abhik', syncFolder: shared });
  const src = path.join(root, 'd.docx');
  fs.writeFileSync(src, makeDocx(['Hello']));
  const docId = ws.addDocument(src, { author: 'Abhik' });
  pushToSyncFolder(ws, docId);
  fs.writeFileSync(ws.workingPath(docId, 'main'), makeDocx(['Hello again']));
  ws.commitWorkingFile(docId, { author: 'Abhik' });
  pushToSyncFolder(ws, docId);
  const bundles = fs.readdirSync(shared).filter(f => f.endsWith('.docu'));
  assert.equal(bundles.length, 1);
});

test('an unchanged push writes nothing new', () => {
  const root = tmp('push2'), shared = tmp('sh2');
  const ws = new Workspace(root);
  ws.setConfig({ ...ws.config(), author: 'Abhik', syncFolder: shared });
  const src = path.join(root, 'd.docx');
  fs.writeFileSync(src, makeDocx(['Hello']));
  const docId = ws.addDocument(src, { author: 'Abhik' });
  assert.ok(pushToSyncFolder(ws, docId));
  assert.equal(pushToSyncFolder(ws, docId), null);
});

test('table blocks compare as single units', () => {
  const tbl = '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Q1</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
  const tbl2 = '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Q1 revised</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
  const a = [{ text: blockText(tbl), xml: tbl }];
  const b = [{ text: blockText(tbl2), xml: tbl2 }];
  const { rows } = compareBlocks(a, b);
  assert.equal(rows[0].type, 'edited');
});
