// The two cases in diff.js that a real document reaches and the fixtures do
// not: a document rewritten from top to bottom, and a document that repeats a
// line.

import test from 'node:test';
import assert from 'node:assert';
import { myersDiff, compareBlocks } from '../src/engine/diff.js';

test('a document rewritten from top to bottom still answers', () => {
  // The search keeps a copy of its frontier for every step so it can walk
  // back, which costs memory proportional to the square of the edit count.
  // Left unbounded this took the application down rather than returning.
  const a = Array.from({ length: 4000 }, (_, i) => `old line ${i}`);
  const b = Array.from({ length: 4000 }, (_, i) => `new line ${i}`);
  const started = Date.now();
  const script = myersDiff(a, b);
  assert.ok(Date.now() - started < 20000, 'the comparison did not come back in time');
  assert.equal(script.filter(s => s.op === 'del').length, 4000);
  assert.equal(script.filter(s => s.op === 'ins').length, 4000);
});

test('an ordinary comparison is unaffected by the ceiling', () => {
  const script = myersDiff(['a', 'b', 'c'], ['a', 'x', 'c']);
  assert.equal(script.filter(s => s.op === 'eq').length, 2);
  assert.equal(script.filter(s => s.op === 'del').length, 1);
  assert.equal(script.filter(s => s.op === 'ins').length, 1);
});

test('a repeated line does not let two moves claim one destination', () => {
  // Both deletions matched the same insertion by text, and the second pairing
  // wrote over the first, so one of them read as a move that went nowhere.
  const block = (t) => ({ text: t, key: t });
  const before = ['keep', 'same line', 'same line', 'tail'].map(block);
  const after = ['same line', 'keep', 'same line', 'tail'].map(block);
  const { rows } = compareBlocks(before, after);
  const froms = rows.filter(r => r.type === 'movedFrom');
  const tos = rows.filter(r => r.type === 'movedTo');
  assert.equal(froms.length, tos.length, 'moves came out unpaired');
  const destinations = new Set(tos.map(r => r.b));
  assert.equal(destinations.size, tos.length, 'two moves claimed one destination');
});
