// palette.test.js
// The color settings are judged by computation rather than by eye. Every color
// the interface shows is checked for contrast against the surface it sits on,
// and every pair of stream colors a person must tell apart is checked for
// separation. A palette that looks plausible and fails here is still a failure.

import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import {
  NEUTRALS, LANE_SETS, DIFF_COLORS, contrast, separation, lightnessGap,
} from '../standards/color.mjs';

// WCAG 2.2 AA for text, and the lower bar the same standard sets for
// interface components and meaningful graphics.
const TEXT_MINIMUM = 4.5;
const GRAPHIC_MINIMUM = 3;

// The first four stream colors carry copies in every document a person is
// likely to open, so they are the set that must hold apart. Oklab distance
// rather than CIELAB, which understates differences at this magnitude.
const SEPARATION_MINIMUM = 0.15;
const LIGHTNESS_MINIMUM = 0.09;

test('text and faint text clear the contrast minimum in both themes', () => {
  for (const [theme, c] of Object.entries(NEUTRALS)) {
    for (const surface of ['paper', 'surface', 'raised']) {
      const ink = contrast(c.ink, c[surface]);
      assert.ok(ink >= TEXT_MINIMUM,
        `${theme} ink on ${surface} is ${ink.toFixed(2)}, below ${TEXT_MINIMUM}`);
      const faint = contrast(c.faint, c[surface]);
      assert.ok(faint >= TEXT_MINIMUM,
        `${theme} faint text on ${surface} is ${faint.toFixed(2)}, below ${TEXT_MINIMUM}`);
    }
  }
});

test('accent, status, and milestone colors clear their minimums', () => {
  for (const [theme, c] of Object.entries(NEUTRALS)) {
    const onAccent = contrast(c.onAccent, c.accent);
    assert.ok(onAccent >= TEXT_MINIMUM,
      `${theme} label on the accent is ${onAccent.toFixed(2)}`);
    for (const role of ['accent', 'gold', 'ins', 'del']) {
      const v = contrast(c[role], c.surface);
      assert.ok(v >= GRAPHIC_MINIMUM,
        `${theme} ${role} on the surface is ${v.toFixed(2)}, below ${GRAPHIC_MINIMUM}`);
    }
  }
});

test('the border that carries structure is visible against its surface', () => {
  for (const [theme, c] of Object.entries(NEUTRALS)) {
    const v = contrast(c.lineStrong, c.surface);
    assert.ok(v >= 1.4, `${theme} strong border is ${v.toFixed(2)} against the surface`);
  }
});

test('stream colors stay apart within every setting, in both themes', () => {
  for (const [theme, modes] of Object.entries(LANE_SETS)) {
    for (const [mode, set] of Object.entries(modes)) {
      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) {
          if (mode === 'monochromacy') {
            const gap = lightnessGap(set[i], set[j]);
            assert.ok(gap >= LIGHTNESS_MINIMUM,
              `${theme} monochromacy ${set[i]} and ${set[j]} differ by ${gap.toFixed(3)}`);
          } else {
            const d = separation(set[i], set[j]);
            assert.ok(d >= SEPARATION_MINIMUM,
              `${theme} ${mode} ${set[i]} and ${set[j]} are ${d.toFixed(3)} apart`);
          }
        }
      }
    }
  }
});

test('every stream color is visible on the theme it belongs to', () => {
  for (const [theme, modes] of Object.entries(LANE_SETS)) {
    for (const [mode, set] of Object.entries(modes)) {
      for (const color of set.slice(0, 4)) {
        const v = contrast(color, NEUTRALS[theme].surface);
        assert.ok(v >= GRAPHIC_MINIMUM,
          `${theme} ${mode} ${color} on the surface is ${v.toFixed(2)}`);
      }
    }
  }
});

test('the deutan and protan settings are genuinely different from each other', () => {
  // Two settings that resolve to the same colors would make one of the two
  // controls a lie, which is the defect this check exists to catch.
  for (const theme of ['dark', 'light']) {
    const deutan = LANE_SETS[theme].deuteranopia;
    const protan = LANE_SETS[theme].protanopia;
    const identical = deutan.filter((c, i) => c === protan[i]).length;
    assert.ok(identical < 3,
      `${theme}: ${identical} stream colors are shared between the two settings`);
  }
});

test('a color vision setting changes the colors it is meant to change', () => {
  // A setting that resolves to the standard palette would be a dead control,
  // which is a defect this portfolio has shipped before.
  for (const theme of ['dark', 'light']) {
    for (const mode of ['deuteranopia', 'protanopia', 'tritanopia', 'monochromacy']) {
      const standard = LANE_SETS[theme].standard;
      const set = LANE_SETS[theme][mode];
      const shared = set.filter((c, i) => c === standard[i]).length;
      assert.ok(shared < 3, `${theme} ${mode} shares ${shared} colors with the standard set`);
    }
  }
});

test('the audited values are the values the stylesheet declares', () => {
  // An audit that grades colors the interface does not use is worse than no
  // audit, because it reports a pass that means nothing. This reads the
  // stylesheet back and compares it against the module the checks above use.
  const css = fs.readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
  // The theme blocks are found by their opening brace so a selector that also
  // appears in a compound rule later in the sheet cannot be picked up instead.
  const blockFor = (selector) => {
    const at = css.indexOf(`${selector} {`);
    assert.ok(at !== -1, `${selector} is missing from the stylesheet`);
    return css.slice(at, css.indexOf('}', at));
  };
  const declared = (block, name) => {
    const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{3,8})`).exec(block);
    return m ? m[1].toLowerCase() : null;
  };

  const themes = {
    light: blockFor(':root'),
    dark: blockFor('html[data-theme="dark"]'),
  };
  const names = {
    paper: 'paper', surface: 'surface', raised: 'raised', ink: 'ink',
    faint: 'faint', line: 'line', lineStrong: 'line-strong',
    accent: 'accent', onAccent: 'on-accent', gold: 'gold',
  };
  for (const [theme, block] of Object.entries(themes)) {
    for (const [key, cssName] of Object.entries(names)) {
      const inCss = declared(block, cssName);
      if (!inCss) continue;
      assert.equal(inCss, NEUTRALS[theme][key].toLowerCase(),
        `${theme} --${cssName} is ${inCss} in the stylesheet but ${NEUTRALS[theme][key]} in the audit`);
    }
  }
});

test('comparison colors read as text on the tint they sit on', () => {
  // Added and removed text is the one place in this application where color
  // carries the argument, so these are held to the text minimum rather than
  // the lower bar a graphic clears.
  for (const [theme, modes] of Object.entries(DIFF_COLORS)) {
    for (const [mode, pair] of Object.entries(modes)) {
      const added = contrast(pair.ins, pair.insBg);
      assert.ok(added >= TEXT_MINIMUM,
        `${theme} ${mode} added text is ${added.toFixed(2)} on its tint`);
      const removed = contrast(pair.del, pair.delBg);
      assert.ok(removed >= TEXT_MINIMUM,
        `${theme} ${mode} removed text is ${removed.toFixed(2)} on its tint`);
    }
  }
});

test('added and removed text are told apart within every setting', () => {
  for (const [theme, modes] of Object.entries(DIFF_COLORS)) {
    for (const [mode, pair] of Object.entries(modes)) {
      const gap = mode === 'monochromacy'
        ? lightnessGap(pair.ins, pair.del)
        : separation(pair.ins, pair.del);
      const need = mode === 'monochromacy' ? LIGHTNESS_MINIMUM : SEPARATION_MINIMUM;
      assert.ok(gap >= need,
        `${theme} ${mode} added and removed differ by only ${gap.toFixed(3)}`);
    }
  }
});

test('the comparison colors in the stylesheet match the audited ones', () => {
  // Same reasoning as the neutrals check above: the audit only means
  // something if it grades what the interface actually paints.
  const css = fs.readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
  const declared = (selector, name) => {
    const at = css.indexOf(`${selector} {`);
    assert.ok(at !== -1, `${selector} is missing from the stylesheet`);
    const block = css.slice(at, css.indexOf('}', at));
    const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{3,8})`).exec(block);
    return m ? m[1].toLowerCase() : null;
  };

  // Each setting names the selector that carries its pair. The standard
  // setting inherits the base theme blocks rather than declaring its own.
  const sources = {
    'light.standard': ':root',
    'dark.standard': 'html[data-theme="dark"]',
    'light.tritanopia': 'html[data-cv="tritanopia"]',
    'dark.tritanopia': 'html[data-theme="dark"][data-cv="tritanopia"]',
    'light.monochromacy': 'html[data-cv="monochromacy"]',
  };
  for (const [key, selector] of Object.entries(sources)) {
    const [theme, mode] = key.split('.');
    for (const role of ['ins', 'del']) {
      const inCss = declared(selector, role);
      if (!inCss) continue;
      assert.equal(inCss, DIFF_COLORS[theme][mode][role].toLowerCase(),
        `${key} --${role} is ${inCss} in the stylesheet, ${DIFF_COLORS[theme][mode][role]} in the audit`);
    }
  }
});
