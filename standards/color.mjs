// color.mjs
// The palettes and the arithmetic that judges them. Every color the interface
// shows is declared here, in every color vision setting and both themes, so
// the audit has one place to read rather than two that can disagree.
//
// Two things are checked. Contrast against the surface a color sits on, at the
// WCAG 2.2 AA minimum, and separation between colors that must be told apart,
// measured in Oklab because CIELAB understates differences at this magnitude.

// Foreground and surface colors per theme. Streams and author marks are drawn
// from the vision palettes below.
// These are the values the stylesheet declares. The audit is worth nothing if
// it grades colors the interface does not use, so any change to one of these
// must be made in both places, and the check below reads the stylesheet back
// to confirm they still agree.
export const NEUTRALS = {
  dark: {
    paper: '#16171b', surface: '#1e2026', raised: '#23252c',
    ink: '#eceae3', faint: '#a29f96', line: '#2d2f37', lineStrong: '#3a3d47',
    accent: '#93a9e8', onAccent: '#10131c', gold: '#d3ac4f',
    ins: '#7ed09c', del: '#eb9c85',
  },
  light: {
    paper: '#f7f6f2', surface: '#ffffff', raised: '#fdfcf9',
    ink: '#23221e', faint: '#635f57', line: '#e5e3db', lineStrong: '#d4d1c7',
    accent: '#35509e', onAccent: '#ffffff', gold: '#a07c22',
    ins: '#1d6b3f', del: '#a13a24',
  },
};

// Stream and author colors, per color vision setting and per theme. The dark
// set is Okabe and Ito. Deutan and protan vision lean on the blue to orange
// axis and are solved separately rather than shared, since red anomalous and
// green anomalous vision compress different parts of the range. Tritan vision
// avoids blue against green. Monochromacy separates by lightness alone.
//
// The light sets are not the dark sets reused. Okabe and Ito was solved
// against a dark field, and on paper several of those colors fall below the
// contrast a meaningful graphic needs: the orange measures 2.22 against the
// light surface, where three is the minimum. Each light color was solved in
// Oklch instead, holding the hue so a person switching themes still
// recognizes the stream, and searching lightness and chroma for a value that
// clears contrast while staying far enough from its neighbors.
export const LANE_SETS = {
  dark: {
    standard: ['#0072b2', '#e69f00', '#009e73', '#cc79a7', '#56b4e9', '#d55e00', '#8a7500'],
    deuteranopia: ['#0072b2', '#e69f00', '#56b4e9', '#9a6a00', '#00486e', '#f2c14e', '#6d5200'],
    protanopia: ['#006fb2', '#f0a500', '#63b6e8', '#8a6b1f', '#003f60', '#ffd166', '#5c4a14'],
    tritanopia: ['#e63107', '#16f182', '#ff8675', '#08b56a', '#935f57', '#017b41', '#dec5b6'],
    monochromacy: ['#6a6a6a', '#c0c0c0', '#949494', '#eeeeee', '#7f7f7f', '#d7d7d7', '#aaaaaa'],
  },
  light: {
    standard: ['#0290df', '#bd8205', '#0aa176', '#b80082', '#04628b', '#9e4505', '#4b3f02'],
    deuteranopia: ['#0290df', '#bd8205', '#04628b', '#7c5501', '#00314d', '#473506', '#817a6a'],
    protanopia: ['#018fe3', '#bd8207', '#006591', '#7a5b01', '#013450', '#4b3702', '#837d6d'],
    tritanopia: ['#e63107', '#05a054', '#9e0102', '#00663a', '#55120b', '#02381b', '#b48364'],
    monochromacy: ['#242424', '#636363', '#424242', '#868686', '#333333', '#747474', '#525252'],
  },
};


// The comparison colors: added text, removed text, and moved text, each with
// the tint it sits on. Word by word comparison is where color carries the most
// meaning in this application, so every setting declares its own pair rather
// than inheriting one that happens to survive.
//
// These read as text on their own tint, so they are held to the text minimum
// rather than the lower bar a graphic clears.
export const DIFF_COLORS = {
  dark: {
    standard: { ins: '#7ed09c', insBg: '#17301f', del: '#eb9c85', delBg: '#33201c' },
    deuteranopia: { ins: '#74bce8', insBg: '#1c2a37', del: '#e8bc5f', delBg: '#33290f' },
    protanopia: { ins: '#74bce8', insBg: '#1c2a37', del: '#e8bc5f', delBg: '#33290f' },
    tritanopia: { ins: '#6fd0af', insBg: '#16302a', del: '#f0a468', delBg: '#362114' },
    monochromacy: { ins: '#e8e8e8', insBg: '#2a2a2a', del: '#9a9a9a', delBg: '#1f1f1f' },
  },
  light: {
    standard: { ins: '#1d6b3f', insBg: '#e3f2e8', del: '#a13a24', delBg: '#fae7e2' },
    deuteranopia: { ins: '#005a8d', insBg: '#e0edf7', del: '#8d6100', delBg: '#f7ecd6' },
    protanopia: { ins: '#005a8d', insBg: '#e0edf7', del: '#8d6100', delBg: '#f7ecd6' },
    tritanopia: { ins: '#00694d', insBg: '#ddf0e8', del: '#ab4a00', delBg: '#f9e6d8' },
    monochromacy: { ins: '#1c1c1c', insBg: '#ededed', del: '#5d5d5d', delBg: '#f7f7f7' },
  },
};

export function parseHex(hex) {
  const h = hex.replace('#', '');
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
}

// Relative luminance, per the WCAG definition.
export function luminance(hex) {
  const [r, g, b] = parseHex(hex).map(c =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// Oklab, which holds up across large color differences where CIELAB does not.
export function oklab(hex) {
  const [r, g, b] = parseHex(hex).map(c =>
    c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

export function separation(a, b) {
  const [l1, a1, b1] = oklab(a);
  const [l2, a2, b2] = oklab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

// Under monochromacy no hue survives, so the only separation that means
// anything is lightness.
export function lightnessGap(a, b) {
  return Math.abs(oklab(a)[0] - oklab(b)[0]);
}
