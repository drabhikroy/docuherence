// editor-text.test.js
// The page is a contenteditable surface, so what a person typed has to be
// read back out of the browser's own markup before it can be written into the
// document. That reading is where text goes missing, and it goes missing
// quietly: every word is still present, joined to its neighbour, which no
// assertion about length or content would catch.
//
// Following ui-labels.test.js, the pure functions are lifted out of the
// interface source and exercised directly, since the interface itself has no
// test harness of its own.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/ui/app.js', import.meta.url), 'utf8');

const grab = (name) => {
  const i = src.indexOf(`function ${name}(`);
  if (i < 0) throw new Error(`${name} not found`);
  let depth = 0;
  const j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}' && --depth === 0) return src.slice(i, k + 1);
  }
  throw new Error(`${name} never closed`);
};

// editedText leans on a set declared beside it, so that comes along too.
const grabConst = (name) => {
  const i = src.indexOf(`const ${name} =`);
  if (i < 0) throw new Error(`${name} not found`);
  const end = src.indexOf(';', src.indexOf(']', i));
  return src.slice(i, end + 1);
};

const { editedText, pastedLines } = new Function(
  `${grabConst('LINE_OF_ITS_OWN')}
   ${grab('editedText')}
   ${grab('pastedLines')}
   return { editedText, pastedLines };`)();

// The shape a browser hands back: text nodes, inline elements, and one
// element per line for anything that was its own paragraph where it came from.
const text = (value) => ({ nodeType: 3, nodeValue: value, childNodes: [] });
const el = (nodeName, childNodes) => ({ nodeType: 1, nodeName, childNodes });

test('paragraphs pasted onto the page stay separate lines', () => {
  // Every word survives either way, which is what made this hard to see: the
  // damage is a missing boundary, not missing text.
  const pasted = el('P', [
    text('The sections below cover the schedule.'),
    el('DIV', [text('The next meeting is on July 3.')]),
    el('DIV', [text('The budget remains close to plan.')]),
  ]);
  assert.strictEqual(editedText(pasted),
    'The sections below cover the schedule.\n'
    + 'The next meeting is on July 3.\n'
    + 'The budget remains close to plan.');
});

test('two words either side of a line are never welded together', () => {
  const pasted = el('P', [el('DIV', [text('attention')]), el('DIV', [text('The next')])]);
  assert.ok(!editedText(pasted).includes('attentionThe'),
    'a boundary with nothing in it joins the words around it');
});

test('a line break is still a line break', () => {
  assert.strictEqual(editedText(el('P', [text('one'), el('BR', []), text('two')])), 'one\ntwo');
});

test('bold and italic inside a sentence add no breaks of their own', () => {
  const styled = el('P', [text('a '), el('B', [text('bold')]), text(' word')]);
  assert.strictEqual(editedText(styled), 'a bold word');
});

test('a nested list arrives as one line per item', () => {
  const list = el('DIV', [el('UL', [
    el('LI', [text('first')]), el('LI', [text('second')]), el('LI', [text('third')]),
  ])]);
  assert.strictEqual(editedText(list), 'first\nsecond\nthird');
});

test('the trailing break a browser leaves behind is dropped', () => {
  assert.strictEqual(editedText(el('P', [text('a line'), el('BR', [])])), 'a line');
});

test('a hard space reads as a space', () => {
  // A browser writes one of these wherever it wants a space to survive
  // editing, and it is not the character anyone typed.
  assert.strictEqual(editedText(el('P', [text('two\u00a0words')])), 'two words');
});

test('an empty paragraph reads as nothing rather than as whitespace', () => {
  assert.strictEqual(editedText(el('P', [])), '');
});

test('pasted lines split the same however the text was written', () => {
  assert.deepEqual(pastedLines('one\ntwo'), ['one', 'two']);
  assert.deepEqual(pastedLines('one\r\ntwo'), ['one', 'two'], 'written on Windows');
  assert.deepEqual(pastedLines('one\rtwo'), ['one', 'two'], 'out of an older application');
});

test('a blank line between paragraphs is kept, because somebody put it there', () => {
  assert.deepEqual(pastedLines('one\n\ntwo'), ['one', '', 'two']);
});

test('a single line pastes as a single line', () => {
  assert.deepEqual(pastedLines('one line only'), ['one line only']);
});
