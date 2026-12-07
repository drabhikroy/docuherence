// writing.test.js
// The project holds itself to a plain writing standard: no contractions, no
// em or en dashes, American spelling, and none of the blocked words. The
// rules live in house-standards/, the copy every app carries, and
// standards.config.json names the files they cover. Reading every file on
// each run means the standard survives without vigilance.

import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../house-standards/standards.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const readJson = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));

// The floor for comment density in a logic file. Prose files carry their
// explanation in the prose itself, and test names are already sentences, so
// neither is measured.
const COMMENT_DENSITY_FLOOR = 0.08;

test('house writing standards', () => {
  const findings = run(root, readJson('standards.config.json'), readJson('house-standards/lexicon.json'));
  assert.deepEqual(findings, [], `writing standards:\n${findings.join('\n')}`);
});

// Source files the comment floor applies to: the app's own JavaScript,
// outside the dependency folder, the build output and the tests.
function sourceFiles() {
  const skip = new Set(['node_modules', 'dist', '.git', 'app', 'test', 'house-standards']);
  const out = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || skip.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|cjs)$/.test(entry.name)) out.push(full);
    }
  })(root);
  return out;
}

test('comments carry real density in every source file', () => {
  // Roughly one commented line in twelve keeps the reasoning next to the
  // code without narrating what the code already says.
  const thin = [];
  for (const file of sourceFiles()) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(l => l.trim());
    const comments = lines.filter(l => /^\s*(\/\/|\/\*|\*)/.test(l)).length;
    const ratio = comments / lines.length;
    if (ratio < COMMENT_DENSITY_FLOOR) thin.push(`${path.relative(root, file)} ${(ratio * 100).toFixed(0)}%`);
  }
  assert.deepEqual(thin, [], `files needing more reasoning in comments:\n${thin.join('\n')}`);
});
