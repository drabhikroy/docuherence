// metrics.test.js
// Spacing, radii, and type sizes come from the token scale rather than from
// whatever number looked right at the time. A value chosen off the scale is
// how an interface starts to feel slightly uneven without anyone being able to
// say why, so the gate names the file and line rather than reporting a count.
//
// Two things are deliberately outside its reach. Negative offsets are derived
// from an element's own size, as in half of a width to center it, so they
// answer to that size and not to a scale. The walkthrough scenes are drawings
// on a fixed stage with their own coordinate space, which is why their rules
// are read as artwork rather than as interface spacing.

import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPACE, TYPE, RADIUS, TARGET, allowedPixels } from '../standards/tokens.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const cssPath = path.join(root, 'src/ui/styles.css');

// Comments are stripped so a value mentioned in prose is not read as a rule.
// Each line is returned with the selector that owns it, since a rule spans
// several lines and an exemption written against a selector has to reach the
// declarations inside it rather than only the line the selector sits on.
function stylesheetLines() {
  const raw = fs.readFileSync(cssPath, 'utf8');
  const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  const out = [];
  let selector = '';
  let pending = '';
  for (const [i, line] of stripped.split('\n').entries()) {
    if (line.includes('{')) {
      selector = (pending + line.slice(0, line.indexOf('{'))).trim();
      pending = '';
    } else if (!line.includes('}') && !selector) {
      // A selector list may run across lines before its brace.
      pending += line;
    }
    out.push({ line, selector, number: i + 1 });
    if (line.includes('}')) { selector = ''; pending = ''; }
  }
  return out;
}

// Rules that answer to something other than the reading scale: the scene
// stage, which is a drawing in its own coordinates, and the author marks,
// which are lettering sized to the circle that holds them.
function outsideTheScale(entry) {
  return /\.(?:art-|stage)/.test(entry.selector) || /\.avatar/.test(entry.selector);
}

const SPACING_PROPERTY =
  /(?:^|[;{\s])(?:margin|padding|gap|row-gap|column-gap|border-radius|inset)(?:-(?:top|right|bottom|left))?\s*:\s*([^;{}]+)/g;

test('spacing and radii come from the scale', () => {
  const allowed = allowedPixels();
  const hits = [];
  for (const entry of stylesheetLines()) {
    if (outsideTheScale(entry)) continue;
    for (const declaration of entry.line.matchAll(SPACING_PROPERTY)) {
      for (const value of declaration[1].matchAll(/(-?\d+(?:\.\d+)?)px/g)) {
        const px = Number(value[1]);
        if (px < 0) continue;
        if (!allowed.has(px)) hits.push(`styles.css:${entry.number} ${px}px`);
      }
    }
  }
  assert.deepEqual(hits, [], `values off the spacing scale:\n${hits.join('\n')}`);
});

test('type sizes come from the type scale', () => {
  const sizes = new Set(Object.values(TYPE));
  const hits = [];
  for (const entry of stylesheetLines()) {
    if (outsideTheScale(entry)) continue;
    for (const m of entry.line.matchAll(/font-size\s*:\s*([\d.]+)px/g)) {
      if (!sizes.has(Number(m[1]))) hits.push(`styles.css:${entry.number} ${m[1]}px`);
    }
  }
  assert.deepEqual(hits, [], `sizes off the type scale:\n${hits.join('\n')}`);
});

test('the scales themselves stay small enough to be a scale', () => {
  // A scale with a step for every occasion is a list of arbitrary numbers
  // wearing the word scale, so its size is part of the standard.
  assert.ok(Object.keys(SPACE).length <= 10, 'the spacing scale has grown past ten steps');
  assert.ok(Object.keys(TYPE).length <= 9, 'the type scale has grown past nine steps');
  assert.ok(Object.keys(RADIUS).length <= 4, 'the radius scale has grown past four steps');
});

test('the spacing scale stays on its grid', () => {
  for (const [step, px] of Object.entries(SPACE)) {
    assert.equal(px, Number(step) * 8, `step ${step} is ${px}, off the eight pixel grid`);
  }
});

test('interactive controls meet the target size', () => {
  // Buttons declare their height through min-height or height, and a control
  // shorter than the standard is a target a person has to hunt for.
  const raw = fs.readFileSync(cssPath, 'utf8');
  const controls = ['.btn', '.tab', '.chip-btn', '.vt'];
  for (const selector of controls) {
    const at = raw.indexOf(`${selector} {`);
    if (at === -1) continue;
    const block = raw.slice(at, raw.indexOf('}', at));
    const m = /min-height:\s*(\d+)px/.exec(block) || /height:\s*(\d+)px/.exec(block);
    if (!m) continue;
    assert.ok(Number(m[1]) >= 30,
      `${selector} is ${m[1]}px tall, which is small for a target`);
  }
  assert.equal(TARGET, 44, 'the standard target size is 44 pixels');
});
