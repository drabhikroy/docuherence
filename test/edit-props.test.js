// The nesting case that a non greedy match got wrong, exercised directly.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/engine/edit.js', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('function paragraphProps'));
const fn = new Function(body.slice(0, body.indexOf('\n}\n') + 3) + '; return paragraphProps;')();

test('a plain paragraph gives back its whole properties element', () => {
  const p = '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r/></w:p>';
  assert.equal(fn(p), '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>');
});

test('a tracked formatting change does not cut the element in half', () => {
  // Word puts a whole pPr inside pPrChange, so the first closing tag is the
  // inner one. Half an element copied into a new paragraph is a file Word
  // refuses to open.
  const p = '<w:p><w:pPr><w:pStyle w:val="Body"/>'
    + '<w:pPrChange w:id="1" w:author="A"><w:pPr><w:pStyle w:val="Old"/></w:pPr></w:pPrChange>'
    + '</w:pPr><w:r/></w:p>';
  const got = fn(p);
  const opens = (got.match(/<w:pPr>/g) || []).length;
  const closes = (got.match(/<\/w:pPr>/g) || []).length;
  assert.equal(opens, closes, `unbalanced markup: ${got}`);
  assert.ok(got.endsWith('</w:pPr>'));
  assert.ok(got.includes('pPrChange'));
});

test('a paragraph with no properties gives back nothing', () => {
  assert.equal(fn('<w:p><w:r/></w:p>'), '');
});
