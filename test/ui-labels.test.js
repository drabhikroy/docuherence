// The interface has no test of its own, so the pure functions the screenshots
// exposed are pulled out and exercised directly. Every case here is something
// visible in a screenshot Abhik sent.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/ui/app.js', import.meta.url), 'utf8');
const grab = (name) => {
  const i = src.indexOf(`function ${name}(`);
  if (i < 0) throw new Error(`${name} not found`);
  let depth = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}' && --depth === 0) return src.slice(i, k + 1);
  }
};
const ctx = grab('titleCase') + '\n' + grab('displayBranch') + '\n' + grab('fitLabel');
const { displayBranch, fitLabel } = new Function(`${ctx}; return { displayBranch, fitLabel };`)();

test('two copies from one person are told apart', () => {
  const a = displayBranch('abhik-roy/counsel-review');
  const b = displayBranch('abhik-roy/second-pass');
  assert.notEqual(a, b, `both copies drew the same label: ${a}`);
  assert.match(a, /Abhik Roy/);
});

test('a dated snapshot is not shown as a machine name', () => {
  const s = displayBranch('main@2026-09-11');
  assert.ok(!s.includes('@'), `an internal name reached the screen: ${s}`);
  assert.match(s, /as it was on/);
});

test('a plain copy with no second part still reads well', () => {
  assert.equal(displayBranch('jerry-garcia/'), "Jerry Garcia's copy");
});

test('main is left alone', () => {
  assert.equal(displayBranch('main'), 'Main');
});

test('a long label is marked as shortened rather than cut mid word', () => {
  const s = fitLabel("Jerry Garcia's copy: Second Pass");
  assert.ok(s.endsWith('\u2026'), `cut without a mark: ${s}`);
  assert.ok(s.length <= 20);
});

// ---- Version numbering ------------------------------------------------------
// The screenshots showed ten versions numbered 1, 1, 2, 2, 3, 3, 4, 4, 5, 6,
// because the stored counter runs per copy. Then two windows showed different
// numbers for the same version, because the replacement counted whatever that
// machine happened to hold and a pull had reached one of them and not the
// other. The number now counts back along a version's own line of descent,
// which travels inside the version, so every machine reaches the same answer.

const num = new Function(`${grab('numberVersions')}
  ${grab('prettyLabel')}
  return (det) => { numberVersions(det); return det.commits.map(c => prettyLabel(c)); };`)();

// Each version descends from the one before it. Timestamps are still set,
// deliberately out of step with the descent in one case below, because the
// descent is what counts now and a test should fail if that quietly changes.
const chain = (...ts) => ({
  commits: ts.map((t, i) => ({
    id: 'c' + i, ts: t, label: 'v0.0.1', parents: i ? ['c' + (i - 1)] : [],
  })),
});

test('two people saving do not produce two Version 1s', () => {
  const labels = num(chain(10, 20, 30, 40));
  assert.deepEqual(labels, ['Version 1', 'Version 2', 'Version 3', 'Version 4']);
});

test('the number follows the line of descent, not the order it is listed in', () => {
  const d = chain(10, 20, 30, 40);
  d.commits = [d.commits[3], d.commits[0], d.commits[2], d.commits[1]];
  assert.deepEqual(num(d), ['Version 4', 'Version 1', 'Version 3', 'Version 2']);
});

test('a version draws the same number whether or not the other copy has arrived', () => {
  // Three saves on this person's line, and one on a colleague's line that
  // branched from the first and happens to sit between two of theirs in time.
  const mine = [
    { id: 'c0', ts: 10, label: 'v0.0.1', parents: [] },
    { id: 'c1', ts: 20, label: 'v0.0.2', parents: ['c0'] },
    { id: 'c2', ts: 40, label: 'v0.0.3', parents: ['c1'] },
  ];
  const hers = { id: 'd1', ts: 30, label: 'v0.0.2', parents: ['c0'] };

  const beforeThePull = num({ commits: mine });
  const afterThePull = num({ commits: [...mine, hers] });

  assert.deepEqual(beforeThePull, ['Version 1', 'Version 2', 'Version 3']);
  assert.deepEqual(afterThePull.slice(0, 3), ['Version 1', 'Version 2', 'Version 3'],
    'her work arriving does not renumber his');
  assert.equal(afterThePull[3], 'Version 2', 'her second save counts on her own line');
});

test('a milestone keeps its own name', () => {
  const d = chain(10, 20);
  d.commits[1].published = true;
  d.commits[1].label = 'v1.0';
  assert.deepEqual(num(d), ['Version 1', 'Milestone 1']);
});

test('a copy named only for its owner does not repeat the default', () => {
  assert.equal(displayBranch('jerry-garcia/main'), "Jerry Garcia's copy");
});
