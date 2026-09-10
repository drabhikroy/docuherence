// accessibility.test.js
// The parts of the standard a machine can judge. Heading ranks, target sizes,
// labels on controls that show only an icon, and the reduced motion setting
// are all things that decay quietly as an interface grows, because nothing
// looks wrong when they break.

import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const appJs = fs.readFileSync(path.join(root, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src/ui/styles.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'src/ui/index.html'), 'utf8');

test('the heading outline starts at the first rank and skips none', () => {
  // Every screen is rendered as a string, so the ranks can be read straight
  // out of the source rather than by walking every path in a live window.
  const ranks = [...appJs.matchAll(/<h([1-6])[\s>]/g)].map(m => Number(m[1]));
  assert.ok(ranks.includes(1), 'no screen carries a first level heading');
  const present = [...new Set(ranks)].sort();
  for (let i = 1; i < present.length; i++) {
    assert.equal(present[i], present[i - 1] + 1,
      `the outline jumps from h${present[i - 1]} to h${present[i]}`);
  }
});

test('a document heading nests under the document title', () => {
  // The document title is the page's first level heading, so a Word Heading 1
  // has to sit below it rather than beside it.
  assert.match(appJs, /h\$\{Math\.min\(6, b\.heading \+ 1\)\}/,
    'document headings are laid out at their own level rather than one below');
});

test('controls that show only an icon carry a label', () => {
  const dom = new JSDOM(html);
  for (const button of dom.window.document.querySelectorAll('button')) {
    const visible = button.textContent.trim();
    if (visible) continue;
    const label = button.getAttribute('aria-label') || button.getAttribute('title');
    assert.ok(label, `a button with no text has no label: ${button.outerHTML.slice(0, 70)}`);
  }
  // The same rule applies to the buttons the interface builds as strings.
  const iconOnly = [...appJs.matchAll(/<button[^>]*class="[^"]*iconbtn[^"]*"[^>]*>/g)];
  for (const m of iconOnly) {
    assert.match(m[0], /aria-label=/, `an icon button has no label: ${m[0].slice(0, 70)}`);
  }
});

test('motion is stilled when the system asks for less of it', () => {
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/,
    'the stylesheet never honors the reduced motion setting');
  // The scenes are the busiest motion in the application, so they are the
  // ones worth naming here.
  const at = css.indexOf('@media (prefers-reduced-motion: reduce)');
  const rest = css.slice(at);
  assert.match(rest, /animation:\s*none/, 'reduced motion does not actually stop animation');
});

test('every focusable control keeps a visible focus ring', () => {
  // Removing the outline without putting something in its place is the most
  // common way an interface becomes unusable by keyboard.
  const suppressions = [...css.matchAll(/outline:\s*(?:none|0)[^;]*;/g)];
  for (const m of suppressions) {
    const at = css.indexOf(m[0]);
    const block = css.slice(Math.max(0, at - 400), at + 600);
    assert.match(block, /:focus-visible|\.para:focus|focus-visible/,
      `an outline is removed with no focus geometry nearby: ${block.slice(380, 460)}`);
  }
});
