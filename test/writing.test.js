// writing.test.js
// The project holds itself to a plain writing standard: no contractions, no
// em or en dashes, and none of the filler vocabulary that marks text as
// machine assembled. Sweeping by hand caught these for a while, which meant
// each new round could quietly reintroduce one. These checks read every
// source and documentation file so the standard survives without vigilance.

import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  bannedPattern, CONTRACTIONS, DASHES, BRITISH, COMMENT_DENSITY_FLOOR,
  PROPERTY_EXEMPTIONS, RENDERING_SENSE,
} from '../standards/lexicon.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// Everything a person could read: source, styles, markup, and prose. The
// dependency folder and build output belong to other authors.
function projectFiles() {
  const skip = new Set(['node_modules', 'dist', '.git', 'app']);
  const wanted = new Set(['.js', '.cjs', '.css', '.html', '.md']);
  const out = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || skip.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (wanted.has(path.extname(entry.name))) out.push(full);
    }
  })(root);
  return out;
}

// Reports each offending line as file:line so a failure points straight at
// the text to rewrite. The lexicon module is skipped because it necessarily
// spells out the words it forbids.
const lexiconPath = fileURLToPath(new URL('../standards/lexicon.mjs', import.meta.url));

function findLines(pattern, exempt = () => false) {
  const hits = [];
  for (const file of projectFiles()) {
    if (file === lexiconPath) continue;
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (exempt(line)) return;
      const match = line.match(pattern);
      if (match) hits.push(`${path.relative(root, file)}:${i + 1} ${match[0]}`);
    });
  }
  return hits;
}

test('no em or en dashes anywhere', () => {
  const hits = findLines(DASHES);
  assert.deepEqual(hits, [], `dashes found:\n${hits.join('\n')}`);
});

test('no contractions in prose or interface copy', () => {
  const hits = findLines(CONTRACTIONS);
  assert.deepEqual(hits, [], `contractions found:\n${hits.join('\n')}`);
});

test('American English spelling throughout', () => {
  const hits = findLines(BRITISH);
  assert.deepEqual(hits, [], `spellings from outside American English:\n${hits.join('\n')}`);
});

test('no filler vocabulary', () => {
  const pattern = bannedPattern();
  const hits = findLines(pattern, line =>
    PROPERTY_EXEMPTIONS.test(line) || RENDERING_SENSE.test(line));
  assert.deepEqual(hits, [], `filler vocabulary found:\n${hits.join('\n')}`);
});

test('comments carry real density in every source file', () => {
  // Roughly one commented line in seven keeps the reasoning next to the
  // code without narrating what the code already says.
  const sources = projectFiles().filter(f => /\.(js|cjs)$/.test(f) && !f.includes(`${path.sep}test${path.sep}`));
  const thin = [];
  for (const file of sources) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(l => l.trim());
    const comments = lines.filter(l => /^\s*(\/\/|\/\*|\*)/.test(l)).length;
    const ratio = comments / lines.length;
    if (ratio < COMMENT_DENSITY_FLOOR) thin.push(`${path.relative(root, file)} ${(ratio * 100).toFixed(0)}%`);
  }
  assert.deepEqual(thin, [], `files needing more reasoning in comments:\n${thin.join('\n')}`);
});
