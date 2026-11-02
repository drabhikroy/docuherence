// edit.test.js
// In-app editing rewrites the text inside runs and nothing else. These checks
// hold that line: formatting survives an edit, structure the editor cannot
// safely rewrite is refused rather than mangled, and the parts of the package
// that editing never touches come through byte for byte.

import test from 'node:test';
import assert from 'node:assert';
import AdmZip from 'adm-zip';
import { makeDocx, readDocx } from '../src/engine/docx.js';
import {
  documentModel, applyEdits, applyParagraphText,
  insertParagraphAfter, removeBlock,
} from '../src/engine/edit.js';

// Builds a document whose body is exactly the markup given, so a test can
// state the structure it cares about rather than working around a generator.
function docWithBody(bodyXml) {
  const zip = new AdmZip(makeDocx(['placeholder']));
  const xml = zip.readAsText('word/document.xml')
    .replace(/<w:p><w:r><w:t xml:space="preserve">placeholder<\/w:t><\/w:r><\/w:p>/, bodyXml);
  zip.updateFile('word/document.xml', Buffer.from(xml, 'utf8'));
  return zip.toBuffer();
}

const MIXED_RUNS =
  '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' +
  '<w:r><w:t xml:space="preserve">The </w:t></w:r>' +
  '<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">quick brown</w:t></w:r>' +
  '<w:r><w:t xml:space="preserve"> fox</w:t></w:r></w:p>';

test('the model reports paragraphs, their style, and their formatting', () => {
  const model = documentModel(docWithBody(MIXED_RUNS));
  const p = model.blocks[0];
  assert.equal(p.kind, 'paragraph');
  assert.equal(p.text, 'The quick brown fox');
  assert.equal(p.heading, 1, 'a Heading 1 style lays out as a first level heading');
  assert.deepEqual(p.runs.map(r => r.bold), [false, true, false]);
});

test('text typed inside a formatted phrase inherits that formatting', () => {
  const before = docWithBody(MIXED_RUNS);
  const after = documentModel(applyEdits(before, [{ index: 0, text: 'The quick reddish brown fox' }]));
  const runs = after.blocks[0].runs;
  assert.equal(runs[1].text, 'quick reddish brown', 'the edit landed in the bold run');
  assert.equal(runs[1].bold, true);
  assert.equal(runs[0].text, 'The ', 'the run before the edit is untouched');
  assert.equal(runs[2].text, ' fox', 'the run after the edit is untouched');
});

test('an edit keeps the paragraph style and the section properties', () => {
  const before = docWithBody(MIXED_RUNS);
  const after = applyEdits(before, [{ index: 0, text: 'Something else entirely' }]);
  assert.equal(documentModel(after).blocks[0].style, 'Heading1');
  const xml = new AdmZip(after).readAsText('word/document.xml');
  assert.match(xml, /<w:sectPr/, 'the section properties survive the rewrite');
});

test('paragraphs carrying tracked changes are read only', () => {
  const tracked =
    '<w:p><w:ins w:id="1" w:author="Priya"><w:r><w:t>inserted words</w:t></w:r></w:ins></w:p>';
  const model = documentModel(docWithBody(tracked));
  assert.equal(model.blocks[0].editable, false);
  assert.match(model.blocks[0].reason, /tracked/);
  // Even asked directly, the paragraph refuses rather than dropping the mark.
  const body = docWithBody(tracked);
  const after = new AdmZip(applyEdits(body, [{ index: 0, text: 'rewritten' }]))
    .readAsText('word/document.xml');
  assert.match(after, /<w:ins /, 'the revision mark is still there');
  assert.match(after, /inserted words/, 'the original text was not replaced');
});

test('paragraphs holding a drawing or a field are read only', () => {
  for (const markup of [
    '<w:p><w:r><w:drawing><wp:inline/></w:drawing></w:r></w:p>',
    '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>PAGE</w:instrText></w:r></w:p>',
  ]) {
    const block = documentModel(docWithBody(markup)).blocks[0];
    assert.equal(block.editable, false, `expected read only: ${markup.slice(0, 40)}`);
  }
});

test('tables are laid out as rows rather than treated as text', () => {
  const table =
    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>City</w:t></w:r></w:p></w:tc>' +
    '<w:tc><w:p><w:r><w:t>Date</w:t></w:r></w:p></w:tc></w:tr>' +
    '<w:tr><w:tc><w:p><w:r><w:t>Eugene</w:t></w:r></w:p></w:tc>' +
    '<w:tc><w:p><w:r><w:t>July 3</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
  const block = documentModel(docWithBody(table)).blocks[0];
  assert.equal(block.kind, 'table');
  assert.equal(block.editable, false);
  assert.deepEqual(block.rows, [['City', 'Date'], ['Eugene', 'July 3']]);
});

test('an empty paragraph accepts its first words', () => {
  const model = documentModel(applyEdits(docWithBody('<w:p><w:pPr/></w:p>'), [{ index: 0, text: 'First words' }]));
  assert.equal(model.blocks[0].text, 'First words');
});

test('tabs and line breaks survive a round trip', () => {
  const withTab = '<w:p><w:r><w:t xml:space="preserve">Name</w:t></w:r><w:r><w:tab/><w:t xml:space="preserve">Value</w:t></w:r></w:p>';
  const before = docWithBody(withTab);
  assert.equal(documentModel(before).blocks[0].text, 'Name\tValue');
  const after = applyEdits(before, [{ index: 0, text: 'Name\tAmount' }]);
  assert.equal(documentModel(after).blocks[0].text, 'Name\tAmount');
  assert.match(new AdmZip(after).readAsText('word/document.xml'), /<w:tab\/>/);
});

test('a new paragraph inherits the properties of the one it follows', () => {
  const listed =
    '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr></w:pPr>' +
    '<w:r><w:t>First item</w:t></w:r></w:p>';
  const after = insertParagraphAfter(docWithBody(listed), 0, 'Second item');
  const model = documentModel(after);
  assert.equal(model.blocks.length, 2);
  assert.equal(model.blocks[1].text, 'Second item');
  assert.equal(model.blocks[1].listed, true, 'the new line stays in the list');
});

test('removing the last block leaves a valid body', () => {
  const after = removeBlock(makeDocx(['Only paragraph']), 0);
  const model = documentModel(after);
  assert.equal(model.blocks.length, 1);
  assert.equal(model.blocks[0].text, '');
  assert.doesNotThrow(() => readDocx(after));
});

test('editing leaves every other part of the package byte for byte', () => {
  const before = docWithBody(MIXED_RUNS);
  const after = applyEdits(before, [{ index: 0, text: 'A different sentence' }]);
  const zipBefore = new AdmZip(before);
  const zipAfter = new AdmZip(after);
  for (const entry of zipBefore.getEntries()) {
    if (entry.entryName === 'word/document.xml') continue;
    const twin = zipAfter.getEntry(entry.entryName);
    assert.ok(twin, `${entry.entryName} is missing after the edit`);
    assert.ok(entry.getData().equals(twin.getData()), `${entry.entryName} changed`);
  }
});

test('an unchanged edit rewrites nothing', () => {
  const block = '<w:p><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">As it was</w:t></w:r></w:p>';
  assert.equal(applyParagraphText(block, 'As it was'), block);
});

test('every edit in a batch is written, not only the first', () => {
  // The page saves all pending paragraphs together as one version, so an
  // edit dropped from the middle of a batch would be lost without a trace.
  const before = makeDocx(['One', 'Two', 'Three']);
  const after = documentModel(applyEdits(before, [
    { index: 0, text: 'Uno' }, { index: 2, text: 'Tres' },
  ]));
  assert.deepEqual(after.blocks.map(b => b.text), ['Uno', 'Two', 'Tres']);
});
