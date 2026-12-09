// selftest.test.js
// The self check is only worth running if it fails when something is wrong.
// Each test below breaks one capability on purpose and confirms the check
// reports exactly that step, and that a healthy build passes every step.

import test from 'node:test';
import assert from 'node:assert/strict';
import { runSelfTest, selfTestReport, SELF_TEST_STEPS } from '../src/engine/selftest.js';
import { Workspace } from '../src/engine/repo.js';

test('a healthy build passes every step of the self check', () => {
  const out = runSelfTest();
  assert.equal(out.passed, true, selfTestReport(out));
  assert.equal(out.results.length, SELF_TEST_STEPS.length);
  assert.ok(out.results.every(r => r.status === 'passed'));
});

// Replaces one method for the length of a check, then puts it back.
function broken(method, replacement) {
  const original = Workspace.prototype[method];
  Workspace.prototype[method] = function (...args) { return replacement.call(this, original, ...args); };
  try { return runSelfTest(); } finally { Workspace.prototype[method] = original; }
}

const failedAt = (out) => out.results.find(r => r.status === 'failed')?.id;

test('the check catches a combine that invents a disagreement', () => {
  const out = broken('merge', function (original, ...args) {
    const r = original.apply(this, args);
    r.conflicts = r.conflicts.concat([{ ours: [], theirs: [] }]);
    return r;
  });
  assert.equal(out.passed, false);
  assert.equal(failedAt(out), 'combine');
  assert.ok(out.results.slice(out.results.findIndex(r => r.id === 'combine') + 1).every(r => r.status === 'skipped'));
});

test('the check catches who wrote this naming the wrong person', () => {
  const out = broken('whoWrote', function (original, ...args) {
    return original.apply(this, args).map(c => c && { ...c, author: 'Ada' });
  });
  assert.equal(failedAt(out), 'who');
});

test('the check catches bringing back the wrong paragraph', () => {
  const out = broken('bringBack', function (original, docId, olderId, row, opts) {
    return original.call(this, docId, olderId, { ...row, a: 0, b: 0, type: 'edited' }, opts);
  });
  assert.equal(failedAt(out), 'bring');
});

test('the check catches a removal that cannot be undone', () => {
  const out = broken('restoreRemoved', function () { return null; });
  assert.equal(failedAt(out), 'remove');
});

test('the check catches a combine that loses a colleague\u2019s paragraph', () => {
  const out = broken('merge', function (original, docId, from, into, opts) {
    // Combining into itself brings nothing in, as a broken combine would.
    return original.call(this, docId, into, into, opts);
  });
  assert.equal(failedAt(out), 'combine');
});

test('the check catches a history check that misses damage', () => {
  const out = broken('verify', function () { return { documents: 1, versions: 1, problems: [] }; });
  assert.equal(failedAt(out), 'verify');
});

test('the check catches a comparison that misreports the change', () => {
  const out = broken('compare', function (original, ...args) {
    const r = original.apply(this, args);
    return { ...r, rows: r.rows.map(x => (x.type === 'edited' ? { ...x, type: 'inserted' } : x)) };
  });
  assert.equal(failedAt(out), 'compare');
});

test('the report names every step and says plainly how it went', () => {
  const text = selfTestReport(runSelfTest(), '0.40.0');
  assert.match(text, /everything works as intended/);
  for (const s of SELF_TEST_STEPS) assert.ok(text.includes(s.title));
});
