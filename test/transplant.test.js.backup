// transplant.test.js
// Exercises the two capabilities added in 0.2: pictures surviving a merge
// from either branch, and collaboration among more than two people with
// attribution that survives relaying through intermediaries.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import AdmZip from 'adm-zip';
import { makeDocx, readDocx } from '../src/engine/docx.js';
import { compareBlocks } from '../src/engine/diff.js';
import { Workspace } from '../src/engine/repo.js';
import { exportBundle, importBundle } from '../src/engine/bundle.js';
import { pushToSyncFolder, pullFromSyncFolder } from '../src/engine/sync.js';

const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const IMG_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';

// Distinct fake image bytes; the content only needs to differ, not render.
const RED_PNG = Buffer.from('89504e470d0a1a0a-red-pixel', 'utf8');
const BLUE_PNG = Buffer.from('89504e470d0a1a0a-blue-pixel', 'utf8');

function tmp(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `plm-${name}-`));
}

// A minimal inline picture paragraph with namespaces declared locally so the
// fragment stays well formed wherever it lands.
function imageParagraph(rId) {
  return '<w:p><w:r><w:drawing ' +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' +
    '<wp:inline><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
    '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    `<pic:blipFill><a:blip r:embed="${rId}" xmlns:r="${R_NS}"/></pic:blipFill>` +
    '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
}

// Puts a block at the end of the body, ahead of the section properties.
// These fixtures used to anchor on the literal string <w:sectPr/>, which
// stopped appearing the moment a created document gained a real page size.
// Nothing failed at the point of insertion; the replace simply matched
// nothing and four tests went on to assert against documents with no picture
// in them. An anchor that can silently match nothing is the fragile part.
function appendBlock(docXml, blockXml) {
  const sect = docXml.lastIndexOf('<w:sectPr');
  const at = sect === -1 ? docXml.lastIndexOf('</w:body>') : sect;
  if (at === -1) throw new Error('no body to append to');
  return docXml.slice(0, at) + blockXml + docXml.slice(at);
}

// Appends an image part, its relationship, its content type, and a drawing
// paragraph to the end of an existing minimal docx.
function appendImage(buf, { rId, mediaName, bytes }) {
  const zip = new AdmZip(buf);
  zip.addFile(`word/media/${mediaName}`, bytes);
  const rels = zip.readAsText('word/_rels/document.xml.rels').replace(
    '</Relationships>',
    `<Relationship Id="${rId}" Type="${IMG_TYPE}" Target="media/${mediaName}"/></Relationships>`);
  zip.updateFile('word/_rels/document.xml.rels', Buffer.from(rels, 'utf8'));
  const ct = zip.readAsText('[Content_Types].xml');
  if (!ct.includes('Extension="png"')) {
    zip.updateFile('[Content_Types].xml', Buffer.from(
      ct.replace('</Types>', '<Default Extension="png" ContentType="image/png"/></Types>'), 'utf8'));
  }
  const doc = appendBlock(zip.readAsText('word/document.xml'), imageParagraph(rId));
  zip.updateFile('word/document.xml', Buffer.from(doc, 'utf8'));
  return zip.toBuffer();
}

function headBuffer(ws, docId, branch = 'main') {
  const store = ws.store(docId);
  return store.getObject(store.commits()[store.refs().branches[branch]].blob);
}

function assertWellFormed(buf) {
  const zip = new AdmZip(buf);
  const p = path.join(os.tmpdir(), `wf-${Date.now()}-${Math.random()}.xml`);
  fs.writeFileSync(p, zip.readAsText('word/document.xml'));
  execFileSync('python3', ['-c', `import xml.dom.minidom; xml.dom.minidom.parse('${p}')`]);
  fs.unlinkSync(p);
}

test('a picture added on a branch survives the merge into main', () => {
  const root = tmp('img');
  const ws = new Workspace(root);
  const src = path.join(root, 'seed.docx');
  fs.writeFileSync(src, makeDocx(['Title', 'Body paragraph', 'Closing']));
  const docId = ws.addDocument(src, { author: 'Abhik' });

  ws.branch(docId, 'figures');
  const wp = ws.workingPath(docId, 'figures');
  fs.writeFileSync(wp, appendImage(fs.readFileSync(wp),
    { rId: 'rId40', mediaName: 'chart.png', bytes: RED_PNG }));
  ws.commitWorkingFile(docId, { author: 'Abhik', message: 'Added the chart' });

  const { conflicts } = ws.merge(docId, 'figures', 'main', { author: 'Abhik' });
  assert.equal(conflicts.length, 0, 'different content merges cleanly');

  const merged = headBuffer(ws, docId);
  const zip = new AdmZip(merged);
  const media = zip.getEntries().filter(e => e.entryName.startsWith('word/media/'));
  assert.equal(media.length, 1, 'the picture part crossed into the merged package');
  assert.ok(media[0].getData().equals(RED_PNG), 'the bytes are intact');

  const rels = zip.readAsText('word/_rels/document.xml.rels');
  const doc = zip.readAsText('word/document.xml');
  const embed = /r:embed="(rId\d+)"/.exec(doc);
  assert.ok(embed, 'the drawing kept a relationship reference');
  assert.ok(rels.includes(`Id="${embed[1]}"`), 'the reference resolves in the merged rels');
  assert.ok(zip.readAsText('[Content_Types].xml').includes('Extension="png"'), 'png registers as a content type');
  assertWellFormed(merged);
});

test('pictures on both branches survive together, even with colliding names and ids', () => {
  const root = tmp('col');
  const ws = new Workspace(root);
  const src = path.join(root, 'seed.docx');
  fs.writeFileSync(src, makeDocx(['Alpha', 'Omega']));
  const docId = ws.addDocument(src, { author: 'Abhik' });

  // Both branches append media/image1.png with the same rId but different
  // bytes, the worst case for collision handling.
  ws.branch(docId, 'side');
  let wp = ws.workingPath(docId, 'side');
  fs.writeFileSync(wp, appendImage(fs.readFileSync(wp),
    { rId: 'rId40', mediaName: 'image1.png', bytes: BLUE_PNG }));
  ws.commitWorkingFile(docId, { author: 'Abhik', message: 'Blue picture on side' });

  ws.checkout(docId, 'main');
  wp = ws.workingPath(docId, 'main');
  fs.writeFileSync(wp, appendImage(fs.readFileSync(wp),
    { rId: 'rId40', mediaName: 'image1.png', bytes: RED_PNG }));
  ws.commitWorkingFile(docId, { author: 'Abhik', message: 'Red picture on main' });

  // Both sides inserted at the same point, a genuine conflict; both
  // readings, and both pictures, must survive into the merged file.
  const { conflicts } = ws.merge(docId, 'side', 'main', { author: 'Abhik' });
  assert.equal(conflicts.length, 1, 'same point insertions conflict');

  const merged = headBuffer(ws, docId);
  const zip = new AdmZip(merged);
  const media = zip.getEntries().filter(e => e.entryName.startsWith('word/media/'));
  assert.equal(media.length, 2, 'both pictures exist as separate parts');
  assert.notEqual(media[0].entryName, media[1].entryName, 'the collision was renamed apart');
  const datas = media.map(e => e.getData());
  assert.ok(datas.some(d => d.equals(RED_PNG)) && datas.some(d => d.equals(BLUE_PNG)));

  const doc = zip.readAsText('word/document.xml');
  const rels = zip.readAsText('word/_rels/document.xml.rels');
  const ids = [...doc.matchAll(/r:embed="(rId\d+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, 2, 'the two drawings reference two distinct ids');
  for (const id of ids) assert.ok(rels.includes(`Id="${id}"`), `${id} resolves in the merged rels`);
  assertWellFormed(merged);
});

test('a reference to a missing part is pruned rather than left dangling', () => {
  const root = tmp('dead');
  const ws = new Workspace(root);
  const src = path.join(root, 'seed.docx');
  fs.writeFileSync(src, makeDocx(['One', 'Two']));
  const docId = ws.addDocument(src, { author: 'Abhik' });

  // A branch gains a paragraph holding text plus a drawing whose rId exists
  // in no rels file at all.
  ws.branch(docId, 'broken');
  const wp = ws.workingPath(docId, 'broken');
  const zip = new AdmZip(fs.readFileSync(wp));
  const drawing = imageParagraph('rId99').slice('<w:p><w:r>'.length, -'</w:r></w:p>'.length);
  const para = `<w:p><w:r><w:t xml:space="preserve">Caption text</w:t>${drawing}</w:r></w:p>`;
  const doc = appendBlock(zip.readAsText('word/document.xml'), para);
  zip.updateFile('word/document.xml', Buffer.from(doc, 'utf8'));
  fs.writeFileSync(wp, zip.toBuffer());
  ws.commitWorkingFile(docId, { author: 'Abhik', message: 'Paragraph with a dead picture' });

  const { conflicts } = ws.merge(docId, 'broken', 'main', { author: 'Abhik' });
  assert.equal(conflicts.length, 0);
  const out = new AdmZip(headBuffer(ws, docId)).readAsText('word/document.xml');
  assert.ok(out.includes('Caption text'), 'the text of the paragraph survives');
  assert.ok(!out.includes('rId99'), 'the dead reference is gone');
  assert.ok(!out.includes('<w:drawing'), 'the unresolvable drawing is pruned');
  assertWellFormed(headBuffer(ws, docId));
});

test('compare flags a paragraph whose only change is its picture', () => {
  const before = readDocx(appendImage(makeDocx(['Caption stays the same']),
    { rId: 'rId40', mediaName: 'a.png', bytes: RED_PNG }));
  const after = readDocx(appendImage(makeDocx(['Caption stays the same']),
    { rId: 'rId40', mediaName: 'a.png', bytes: BLUE_PNG }));
  // The image paragraph carries no text, so its media fingerprint is the
  // whole difference; block keys make that visible to the diff.
  const r = compareBlocks(before.blocks, after.blocks);
  const changed = r.rows.filter(x => x.type !== 'same');
  assert.ok(changed.length >= 1, 'the picture swap registers as a change');
});

test('three people collaborate through one folder and attribution survives relaying', () => {
  const shared = tmp('shared3');
  const people = {};
  for (const name of ['Abhik', 'Priya', 'Carlos']) {
    const ws = new Workspace(tmp(name.toLowerCase()));
    ws.setConfig({ ...ws.config(), author: name, syncFolder: shared });
    people[name] = ws;
  }

  // Abhik starts the document and shares it as a bundle to both others.
  const seed = path.join(os.tmpdir(), `seed3-${Date.now()}.docx`);
  fs.writeFileSync(seed, makeDocx(['Title', 'Methods', 'Results', 'Discussion']));
  const docId = people.Abhik.addDocument(seed, { author: 'Abhik' });
  const bundlePath = path.join(os.tmpdir(), `seed3-${Date.now()}.docu`);
  exportBundle(people.Abhik, docId, bundlePath, { author: 'Abhik' });
  importBundle(people.Priya, bundlePath);
  importBundle(people.Carlos, bundlePath);
  fs.unlinkSync(bundlePath);

  // Each of the three edits a different paragraph and pushes.
  const edit = (ws, who, before, after) => {
    ws.checkout(docId, 'main');
    const p = ws.workingPath(docId, 'main');
    const zip = new AdmZip(fs.readFileSync(p));
    const doc = zip.readAsText('word/document.xml').replace(`>${before}<`, `>${after}<`);
    zip.updateFile('word/document.xml', Buffer.from(doc, 'utf8'));
    fs.writeFileSync(p, zip.toBuffer());
    ws.commitWorkingFile(docId, { author: who, message: `${who} edit` });
    pushToSyncFolder(ws, docId);
  };
  edit(people.Priya, 'Priya', 'Methods', 'Methods, tightened');
  edit(people.Carlos, 'Carlos', 'Results', 'Results, expanded');
  edit(people.Abhik, 'Abhik', 'Discussion', 'Discussion, reframed');

  // Everyone pulls; each sees the other two arrive on attributed branches
  // with exactly one owner segment, never a double prefix.
  for (const [name, ws] of Object.entries(people)) {
    pullFromSyncFolder(ws);
    const foreign = Object.keys(ws.store(docId).refs().branches).filter(b => b.includes('/'));
    assert.equal(foreign.length, 2, `${name} sees exactly two foreign branches`);
    for (const b of foreign) {
      assert.ok(!/\/.*\//.test(b), `${name} never sees a double prefix: ${b}`);
    }
  }

  // Abhik merges both collaborators; every edit touched a different
  // paragraph, so both merges land without conflict.
  const abhik = people.Abhik;
  const foreign = Object.keys(abhik.store(docId).refs().branches).filter(b => b.includes('/'));
  let totalConflicts = 0;
  for (const b of foreign.sort()) {
    const { conflicts } = abhik.merge(docId, b, 'main', { author: 'Abhik' });
    totalConflicts += conflicts.length;
  }
  assert.equal(totalConflicts, 0, 'independent paragraph edits merge silently');
  const finalDoc = new AdmZip(headBuffer(abhik, docId)).readAsText('word/document.xml');
  for (const s of ['Methods, tightened', 'Results, expanded', 'Discussion, reframed']) {
    assert.ok(finalDoc.includes(s), `merged document holds: ${s}`);
  }

  // Abhik pushes the merged result; Priya pulls it. Carlos's work relayed
  // through Abhik must arrive at Priya as carlos/main, never as
  // abhik/carlos/main, and nothing of hers is disturbed.
  pushToSyncFolder(abhik, docId);
  pullFromSyncFolder(people.Priya);
  const priyaBranches = Object.keys(people.Priya.store(docId).refs().branches);
  assert.ok(priyaBranches.includes('carlos/main'), 'relayed attribution survives one hop');
  assert.ok(!priyaBranches.some(b => b.includes('abhik/carlos')), 'no double prefixing anywhere');
});
