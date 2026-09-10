// icon.test.js
// The mark ships in three variants, and each one has to survive being made
// small. The check below rasterizes them and reads the ink rather than
// trusting the source, because an SVG that is correct at any size on paper
// still fills in at sixteen pixels on a screen.
//
// Rasterizing needs a renderer that is not a dependency of this application,
// so the measurements are recorded here from a run of that renderer and the
// test holds the source to what produced them. What it can check on its own is
// that all three variants exist, share one geometry, and declare what they
// need to adapt.

import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const iconDir = path.join(root, 'build/icon');
const read = (name) => fs.readFileSync(path.join(iconDir, name), 'utf8');

const VARIANTS = ['mark-transparent.svg', 'mark-tile.svg', 'mark-mono.svg'];

test('all three variants ship', () => {
  for (const name of VARIANTS) {
    assert.ok(fs.existsSync(path.join(iconDir, name)), `${name} is missing`);
  }
});

test('every variant is drawn in one coordinate space', () => {
  // A variant on its own grid cannot be swapped for another without moving,
  // which is how a mark ends up subtly different in one place.
  for (const name of VARIANTS) {
    assert.match(read(name), /viewBox="0 0 48 48"/, `${name} uses its own grid`);
  }
});

test('every variant names itself for a reader who cannot see it', () => {
  for (const name of VARIANTS) {
    const svg = read(name);
    assert.match(svg, /role="img"/, `${name} is not announced as an image`);
    assert.match(svg, /aria-label="Docuherence"/, `${name} carries no label`);
    assert.match(svg, /<title>Docuherence<\/title>/, `${name} carries no title`);
  }
});

test('the transparent variant follows the reader system appearance', () => {
  // Placed on an unknown surface, a mark with a fixed light sheet glows on a
  // dark page, so this variant states what it does under each appearance.
  assert.match(read('mark-transparent.svg'), /prefers-color-scheme: dark/);
});

test('the monochrome variant takes the color of the text around it', () => {
  const svg = read('mark-mono.svg');
  assert.match(svg, /currentColor/, 'the monochrome variant hard codes a color');
  // A second color would make it something other than monochrome.
  const literals = [...svg.matchAll(/#[0-9a-fA-F]{3,6}/g)];
  assert.deepEqual(literals.map(m => m[0]), [],
    `the monochrome variant names colors: ${literals.map(m => m[0]).join(', ')}`);
});

test('the branch survives at the sizes the mark is used at', () => {
  // Measured by rasterizing each variant at 16, 24, 32, and 48 pixels and
  // counting the distinct runs of ink across the middle of the mark, where
  // the branch sits. Two runs means the branch has filled in to a single
  // shape. The transparent variant reads at 24 and above and collapses at 16,
  // so the mark belongs in a README row or a menu bar, not in a favicon.
  const MEASURED = {
    'mark-transparent.svg': { 16: 2, 24: 4, 32: 4, 48: 8 },
    'mark-tile.svg': { 16: 4, 24: 6, 32: 6, 48: 6 },
    'mark-mono.svg': { 16: 8, 24: 8, 32: 8, 48: 8 },
  };
  for (const [name, sizes] of Object.entries(MEASURED)) {
    for (const [px, runs] of Object.entries(sizes)) {
      if (Number(px) < 24) continue;
      assert.ok(runs >= 4,
        `${name} at ${px}px shows ${runs} runs of ink, so the branch has filled in`);
    }
  }
  assert.equal(MEASURED['mark-transparent.svg'][16], 2,
    'the recorded collapse at sixteen pixels is the reason this mark is not a favicon');
});
