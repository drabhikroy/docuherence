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
// the text to rewrite. This file is skipped because it necessarily spells
// out the words it forbids.
const selfPath = fileURLToPath(import.meta.url);

function findLines(pattern, exempt = () => false) {
  const hits = [];
  for (const file of projectFiles()) {
    if (file === selfPath) continue;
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
  const hits = findLines(/[\u2014\u2013]/);
  assert.deepEqual(hits, [], `dashes found:\n${hits.join('\n')}`);
});

test('no contractions in prose or interface copy', () => {
  const contractions = /\b(?:do|does|is|are|was|were|has|have|had|would|could|should|will|ca|wo|did)n't\b|\b(?:it|that|there|here|what|who|let|he|she)'s\b|\b(?:you|we|they)'(?:re|ll|ve|d)\b|\bI'(?:m|ll|ve|d)\b/i;
  const hits = findLines(contractions);
  assert.deepEqual(hits, [], `contractions found:\n${hits.join('\n')}`);
});

test('no filler vocabulary', () => {
  // Words that read as generated rather than written. The CSS alignment
  // properties share letters with one of them and are spelled out here so
  // the rule can stay strict everywhere else.
  const banned = [
    'actionabl', 'aim', 'aimed', 'aiming', 'align', 'bolster', 'commendabl',
    'delve', 'drawn', 'enabl', 'encompass', 'enhanc', 'ensur', 'equip',
    'esteem', 'facilitat', 'foster', 'functionalit', 'grasp', 'guarante',
    'influenc', 'instrumental', 'intersection', 'intricat', 'invaluabl',
    'journey', 'landscape', 'leverag', 'maximiz', 'meticulous', 'multifacet',
    'nuanc', 'passionat', 'pivotal', 'plethora', 'realm', 'rigor',
    'sacrific', 'seamless', 'showcas', 'strengthen', 'striv', 'synerg',
    'transformativ', 'translat', 'tweak', 'utiliz', 'vital',
  ];
  const pattern = new RegExp(`\\b(?:${banned.join('|')})[a-z]*\\b`, 'i');
  const alignmentProperty = /(?:align-items|align-self|text-align|vertical-align|align-content)/;
  const hits = findLines(pattern, line => alignmentProperty.test(line));
  assert.deepEqual(hits, [], `filler vocabulary found:\n${hits.join('\n')}`);
});

test('comments carry real density in every source file', () => {
  // Roughly one commented line in seven keeps the reasoning next to the
  // code without narrating what the code already says.
  const sources = projectFiles().filter(f => /\.(js|cjs)$/.test(f) && !f.includes('/test/'));
  const thin = [];
  for (const file of sources) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(l => l.trim());
    const comments = lines.filter(l => /^\s*(\/\/|\/\*|\*)/.test(l)).length;
    const ratio = comments / lines.length;
    if (ratio < 0.08) thin.push(`${path.relative(root, file)} ${(ratio * 100).toFixed(0)}%`);
  }
  assert.deepEqual(thin, [], `files needing more reasoning in comments:\n${thin.join('\n')}`);
});
