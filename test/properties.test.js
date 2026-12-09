// properties.test.js
// Randomized checks of the promises the comparison, combining, and marking
// code makes, run over thousands of generated documents rather than a handful
// of chosen ones. Each property is stated in the test name. The generator is
// seeded, so a failure always reproduces.

import test from 'node:test';
import assert from 'node:assert/strict';
import { myersDiff, compareBlocks, similarity } from '../src/engine/diff.js';
import { merge3 } from '../src/engine/merge.js';
import { markChanges } from '../src/engine/tracked.js';
import { makeDocx, readDocx } from '../src/engine/docx.js';

function seeded(start) {
  let s = start;
  return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
}

// The length of the longest common subsequence, by the textbook table. Slow,
// and obviously right, which is the point of a reference.
function lcsLength(a, b) {
  const d = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = a[i - 1] === b[j - 1] ? d[i - 1][j - 1] + 1 : Math.max(d[i - 1][j], d[i][j - 1]);
    }
  }
  return d[a.length][b.length];
}

test('a comparison rebuilds both sides exactly and keeps the most text in common', () => {
  const rnd = seeded(7);
  const pick = (n) => Math.floor(rnd() * n);
  for (let t = 0; t < 3000; t++) {
    const a = Array.from({ length: pick(14) }, () => `w${pick(5)}`);
    const b = Array.from({ length: pick(14) }, () => `w${pick(5)}`);
    const script = myersDiff(a, b);
    const newSide = script.filter(s => s.op !== 'del').map(s => (s.op === 'eq' ? a[s.a] : b[s.b]));
    const oldSide = script.filter(s => s.op !== 'ins').map(s => a[s.a]);
    assert.deepEqual(newSide, b);
    assert.deepEqual(oldSide, a);
    const kept = script.filter(s => s.op === 'eq');
    assert.ok(kept.every(s => a[s.a] === b[s.b]));
    assert.equal(kept.length, lcsLength(a, b), 'no shorter list of changes exists');
  }
});

// Documents are lists of distinct paragraphs with a few random edits applied:
// removals, insertions, and rewrites.
function edited(base, rnd) {
  const pick = (n) => Math.floor(rnd() * n);
  const out = [...base];
  for (let e = pick(3); e > 0; e--) {
    const at = pick(out.length + 1);
    const kind = pick(3);
    if (kind === 0 && out.length) out.splice(Math.min(at, out.length - 1), 1);
    else if (kind === 1) out.splice(at, 0, `added ${pick(100000)}`);
    else if (out.length) out[Math.min(at, out.length - 1)] += ` changed ${pick(9)}`;
  }
  return out;
}
const blocks = (texts) => texts.map(text => ({ text, xml: `<w:p>${text}</w:p>` }));
const textsOf = (result) => result.merged.map(x => (x.conflict ? null : x.text));

test('combining with a side that changed nothing gives the other side, with no disagreement', () => {
  const rnd = seeded(11);
  for (let t = 0; t < 2000; t++) {
    const base = Array.from({ length: Math.floor(rnd() * 10) }, (_, i) => `paragraph ${i}`);
    const work = edited(base, rnd);
    for (const r of [merge3(blocks(base), blocks(work), blocks(base)),
                     merge3(blocks(base), blocks(base), blocks(work)),
                     merge3(blocks(base), blocks(work), blocks(work))]) {
      assert.equal(r.conflicts.length, 0);
      assert.deepEqual(textsOf(r), work);
    }
  }
});

test('who combines into whom never changes how many disagreements there are', () => {
  const rnd = seeded(13);
  for (let t = 0; t < 2000; t++) {
    const base = Array.from({ length: Math.floor(rnd() * 10) }, (_, i) => `paragraph ${i}`);
    const x = edited(base, rnd), y = edited(base, rnd);
    const one = merge3(blocks(base), blocks(x), blocks(y));
    const two = merge3(blocks(base), blocks(y), blocks(x));
    assert.equal(one.conflicts.length, two.conflicts.length);
  }
});

test('a clean combine loses nothing either person added and keeps nothing either removed', () => {
  const rnd = seeded(17);
  for (let t = 0; t < 2000; t++) {
    const base = Array.from({ length: Math.floor(rnd() * 10) }, (_, i) => `paragraph ${i}`);
    const x = edited(base, rnd), y = edited(base, rnd);
    const r = merge3(blocks(base), blocks(x), blocks(y));
    if (r.conflicts.length) {
      for (const c of r.conflicts) assert.ok(c.ours.length + c.theirs.length > 0, 'a disagreement keeps a reading');
      continue;
    }
    const out = textsOf(r);
    for (const s of [...x, ...y]) if (!base.includes(s)) assert.ok(out.includes(s), `kept ${s}`);
    for (const s of base) {
      if (x.includes(s) && y.includes(s)) assert.ok(out.includes(s), `kept ${s}`);
      if (!x.includes(s) || !y.includes(s)) assert.ok(!out.includes(s), `left out ${s}`);
    }
  }
});

test('a paragraph with one word changed reads as an edit, however short it is', () => {
  // Word overlap alone scores "Hello world" against "Hello there" at one in
  // three, below the pairing line, and would show a deletion and an insertion.
  assert.ok(similarity('Hello world', 'Hello there') > 0.35);
  assert.ok(similarity('Budget', 'Budgets') > 0.35);
  assert.ok(similarity('The cat sat', 'Quarterly revenue rose') < 0.35, 'unrelated text stays unrelated');
  const { rows } = compareBlocks(blocks(['Title', 'Hello world', 'End']), blocks(['Title', 'Hello there', 'End']));
  assert.deepEqual(rows.map(r => r.type), ['same', 'edited', 'same']);
});

test('comparing two completely rewritten long documents finishes promptly', () => {
  const before = Array.from({ length: 4000 }, (_, i) => `Paragraph number ${i} of the old text`);
  const after = before.map((p, i) => `Entirely different wording ${i * 7} here`);
  const started = Date.now();
  compareBlocks(blocks(before), blocks(after));
  assert.ok(Date.now() - started < 5000, `took ${Date.now() - started} ms`);
});

// Accepting every mark in Word must give the newer version, and rejecting
// every mark the older one.
const acceptAll = (xml) => xml
  .replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, '')
  .replace(/<w:ins\b[^>]*>([\s\S]*?)<\/w:ins>/g, '$1');
const rejectAll = (xml) => xml
  .replace(/<w:ins\b[^>]*>[\s\S]*?<\/w:ins>/g, '')
  .replace(/<w:del\b[^>]*>([\s\S]*?)<\/w:del>/g, '$1')
  .replace(/<w:delText(\s[^>]*)?>/g, '<w:t$1>').replace(/<\/w:delText>/g, '</w:t>');
const paragraphsOf = (xml) => xml.split('</w:p>')
  .map(p => [...p.matchAll(/<w:t[^>]*>([^<]*)</g)].map(m => m[1]).join(''))
  .filter(t => t.length);

test('marked changes accept to the newer version and reject to the older, for any edits', () => {
  const rnd = seeded(19);
  const words = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'fox', 'golf', 'hotel'];
  const sentence = () => Array.from({ length: 2 + Math.floor(rnd() * 6) }, () => words[Math.floor(rnd() * words.length)]).join(' ');
  for (let t = 0; t < 250; t++) {
    const before = Array.from({ length: 1 + Math.floor(rnd() * 7) }, (_, i) => `${i} ${sentence()}`);
    const after = [...before];
    for (let e = 1 + Math.floor(rnd() * 3); e > 0; e--) {
      const at = Math.floor(rnd() * after.length);
      const kind = Math.floor(rnd() * 4);
      if (kind === 0 && after.length > 1) after.splice(at, 1);
      else if (kind === 1) after.splice(at, 0, `new ${sentence()}`);
      else if (kind === 2) after[at] = `${after[at]} ${sentence()}`;
      else if (after.length > 1) { const [p] = after.splice(at, 1); after.splice(Math.floor(rnd() * after.length), 0, p); }
    }
    const marked = markChanges(makeDocx(before), makeDocx(after), 'Priya');
    if (!marked) { assert.deepEqual(after, before); continue; }
    const xml = readDocx(marked).blocks.map(b => b.xml).join('');
    assert.deepEqual(paragraphsOf(acceptAll(xml)), after, `accept: ${JSON.stringify([before, after])}`);
    assert.deepEqual(paragraphsOf(rejectAll(xml)), before, `reject: ${JSON.stringify([before, after])}`);
  }
});

// Deciding inside Docuherence must agree with Word: accepting every change
// gives the newer version, and keeping everything as it was gives the older.
test('settling every change here gives the same result as Word would', async () => {
  const { pendingChanges, settleChanges } = await import('../src/engine/settle.js');
  const rnd = seeded(23);
  const words = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'fox', 'golf', 'hotel'];
  const sentence = () => Array.from({ length: 2 + Math.floor(rnd() * 6) }, () => words[Math.floor(rnd() * words.length)]).join(' ');
  const texts = (buf) => readDocx(buf).blocks.map(b => b.text).filter(t => t.length);
  let decided = 0;
  for (let t = 0; t < 250; t++) {
    const before = Array.from({ length: 1 + Math.floor(rnd() * 7) }, (_, i) => `${i} ${sentence()}`);
    const after = [...before];
    for (let e = 1 + Math.floor(rnd() * 3); e > 0; e--) {
      const at = Math.floor(rnd() * after.length);
      const kind = Math.floor(rnd() * 4);
      if (kind === 0 && after.length > 1) after.splice(at, 1);
      else if (kind === 1) after.splice(at, 0, `new ${sentence()}`);
      else if (kind === 2) after[at] = `${after[at]} ${sentence()}`;
      else if (after.length > 1) { const [p] = after.splice(at, 1); after.splice(Math.floor(rnd() * after.length), 0, p); }
    }
    const marked = markChanges(makeDocx(before), makeDocx(after), 'Priya');
    if (!marked) continue;
    const groups = pendingChanges(marked);
    assert.ok(groups.length > 0);
    assert.ok(groups.every(g => g.settleable), 'every change made here can be decided here');
    const all = (choice) => Object.fromEntries(groups.map(g => [g.id, choice]));
    assert.deepEqual(texts(settleChanges(marked, all('accept'))), after.filter(Boolean));
    assert.deepEqual(texts(settleChanges(marked, all('reject'))), before.filter(Boolean));
    decided++;
  }
  assert.ok(decided > 150);
});

test('the base of a combine is the newest shared version, however the paths run', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { Store } = await import('../src/engine/store.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'docu-base-'));
  const store = Store.init(dir, { title: 'Base' });
  const graph = {
    root: { parents: [], ts: 1 }, shared: { parents: ['root'], ts: 2 },
    a1: { parents: ['shared'], ts: 3 }, a2: { parents: ['a1'], ts: 4 }, a3: { parents: ['a2'], ts: 5 },
    side: { parents: ['root'], ts: 6 }, b: { parents: ['side', 'shared'], ts: 7 },
  };
  fs.writeFileSync(path.join(dir, 'commits.json'), JSON.stringify(graph));
  // From b the root is two steps away by one path, and the shared version one
  // step away by the other. The shared version is the right base either way.
  assert.equal(store.mergeBase('a3', 'b'), 'shared');
  assert.equal(store.mergeBase('b', 'a3'), 'shared');
  // Two people who each combined the other's work have two equally good
  // bases. The newer one is used, and the answer does not depend on order.
  const cross = {
    root: { parents: [], ts: 1 }, x: { parents: ['root'], ts: 2 }, y: { parents: ['root'], ts: 3 },
    mx: { parents: ['x', 'y'], ts: 4 }, my: { parents: ['y', 'x'], ts: 5 },
  };
  fs.writeFileSync(path.join(dir, 'commits.json'), JSON.stringify(cross));
  assert.equal(store.mergeBase('mx', 'my'), 'y');
  assert.equal(store.mergeBase('my', 'mx'), 'y');
});
