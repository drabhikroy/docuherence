// The markup rules that decide whether Word will open the file at all.
//
// Every case here produced a document that a reader would refuse, and none of
// them were covered: the existing suites exercise the happy shapes that
// makeDocx produces, and these are the shapes that come back from Word and
// LibreOffice after a person has been working in them.

import test from 'node:test';
import assert from 'node:assert';
import AdmZip from 'adm-zip';
import {
  encodeAttr, wrapTracked, shadeBlock, readDocx, makeDocx,
} from '../src/engine/docx.js';

test('a name with quotation marks does not end the attribute early', () => {
  // Author names come straight from Settings, so this is one typed name away.
  const x = wrapTracked('<w:p><w:r><w:t>hello</w:t></w:r></w:p>', 'ins', 'John "Jack" O\'Neil');
  assert.ok(x, 'the block should have been wrapped');
  const authors = [...x.matchAll(/w:author="([^"]*)"/g)].map(m => m[1]);
  assert.ok(authors.length > 0, 'no author attribute was written');
  for (const a of authors) {
    assert.ok(!a.includes('"'), `a raw quotation mark survived into ${a}`);
  }
  // Quotation marks and apostrophes must survive as entities rather than
  // vanish, so the name still reads correctly in Word.
  assert.ok(x.includes('&quot;'), 'the quotation marks were lost');
  assert.ok(x.includes('&apos;'), 'the apostrophe was lost');
});

test('encodeAttr leaves ordinary text alone', () => {
  assert.equal(encodeAttr('Abhik Roy'), 'Abhik Roy');
  assert.equal(encodeAttr('a & b'), 'a &amp; b');
});

test('shading a paragraph whose properties element is self closing', () => {
  // Both Word and LibreOffice write <w:pPr/> for a paragraph with none. Adding
  // a second properties element beside it is markup no reader accepts.
  const x = shadeBlock('<w:p><w:pPr/><w:r><w:t>hi</w:t></w:r></w:p>', 'FFEEEE');
  assert.equal((x.match(/<w:pPr/g) || []).length, 1, `two properties elements: ${x}`);
  assert.ok(x.includes('w:shd'), 'the shading was not applied');
  assert.ok(!/<w:pPr\s*\/>/.test(x), 'the empty element was left behind');
});

test('a tracked change on a paragraph with a self closing properties element', () => {
  const x = wrapTracked('<w:p><w:pPr/><w:r><w:t>hi</w:t></w:r></w:p>', 'del', 'Abhik Roy');
  assert.ok(x, 'the block should have been wrapped');
  assert.equal((x.match(/<w:pPr/g) || []).length, 1, `two properties elements: ${x}`);
  assert.ok(x.includes('<w:delText'), 'deleted text must move into delText');
});

test('a document cut off before its body is refused rather than misread', () => {
  // This function is what stands between a file caught halfway through a save
  // and the version history. It only checked that the part existed.
  const whole = makeDocx(['hello']);
  const zip = new AdmZip(whole);
  const xml = zip.readAsText('word/document.xml');
  zip.updateFile('word/document.xml', Buffer.from(xml.slice(0, xml.indexOf('<w:body')), 'utf8'));
  assert.throws(() => readDocx(zip.toBuffer()), /body/i);
});

test('a whole document still reads', () => {
  const doc = readDocx(makeDocx(['hello', 'world']));
  assert.equal(doc.blocks.length, 2);
  assert.equal(doc.blocks[0].text, 'hello');
});
