// merge.js
// Three way merge of block sequences with GNU diff3 semantics. The base is
// the nearest shared ancestor of the two branches. Each side's edits become
// hunks over base coordinates; hunks that do not overlap on the base apply
// independently, so two people editing different paragraphs merge silently.
// Hunks that do overlap keep both readings and surface as a conflict, which
// mirrors how Simul Docs isolates conflicting edits for the owner to settle.

import { myersDiff } from './diff.js';

// Condenses a Myers script into replacement hunks. Each hunk says: the base
// range [bStart, bEnd) was replaced by the side range [sStart, sEnd). A pure
// insertion has a zero length base range anchored at its insertion point.
function hunksOf(script) {
  const hunks = [];
  let b = 0, s = 0, cur = null;
  for (const step of script) {
    if (step.op === 'eq') {
      if (cur) { hunks.push(cur); cur = null; }
      b++; s++;
    } else {
      if (!cur) cur = { bStart: b, bEnd: b, sStart: s, sEnd: s };
      if (step.op === 'del') cur.bEnd = ++b;
      else cur.sEnd = ++s;
    }
  }
  if (cur) hunks.push(cur);
  return hunks;
}

// Base index to side index for every matched block, used to copy stable
// content from a side (preserving that side's formatting) and to recover the
// side range that corresponds to a group's base range.
function matchMap(script) {
  const map = new Map();
  for (const step of script) if (step.op === 'eq') map.set(step.a, step.b);
  return map;
}

// Two base ranges overlap when they share base blocks. Zero length ranges
// (insertions) overlap a range only when strictly inside it, or when both
// are zero length at the same point, which is two people inserting at the
// same spot and is a genuine conflict.
function overlaps(a1, a2, b1, b2) {
  if (a1 === a2 && b1 === b2) return a1 === b1;
  if (a1 === a2) return b1 < a1 && a1 < b2;
  if (b1 === b2) return a1 < b1 && b1 < a2;
  return a1 < b2 && b1 < a2;
}

// Recovers the side range [start, end) that a group's base range maps to,
// as the tight span around the group's own hunks plus the matched images of
// base blocks inside the range not covered by those hunks.
function sideRange(gs, ge, groupHunks, side, mm) {
  let lo = Infinity, hi = -Infinity;
  for (const h of groupHunks) {
    if (h.side !== side) continue;
    lo = Math.min(lo, h.sStart);
    hi = Math.max(hi, h.sEnd);
  }
  for (let p = gs; p < ge; p++) {
    if (mm.has(p)) {
      lo = Math.min(lo, mm.get(p));
      hi = Math.max(hi, mm.get(p) + 1);
    }
  }
  if (lo === Infinity) return [0, 0, false];
  return [lo, hi, true];
}

export function merge3(baseBlocks, oursBlocks, theirsBlocks) {
  // Diffing runs over keys rather than plain text, so a paragraph whose
  // only change is a different picture still registers as changed.
  const bT = baseBlocks.map(x => x.key ?? x.text);
  const oT = oursBlocks.map(x => x.key ?? x.text);
  const tT = theirsBlocks.map(x => x.key ?? x.text);
  const so = myersDiff(bT, oT);
  const st = myersDiff(bT, tT);
  const mo = matchMap(so);
  const mt = matchMap(st);
  const hunks = [
    ...hunksOf(so).map(h => ({ ...h, side: 'ours' })),
    ...hunksOf(st).map(h => ({ ...h, side: 'theirs' })),
  ].sort((a, b) => a.bStart - b.bStart || a.bEnd - b.bEnd);

  // Sweep the sorted hunks into groups of mutually overlapping base ranges.
  const groups = [];
  for (const h of hunks) {
    const g = groups[groups.length - 1];
    if (g && overlaps(g.bStart, g.bEnd, h.bStart, h.bEnd)) {
      g.bEnd = Math.max(g.bEnd, h.bEnd);
      g.hunks.push(h);
    } else {
      groups.push({ bStart: h.bStart, bEnd: h.bEnd, hunks: [h] });
    }
  }

  const out = [];
  const conflicts = [];

  // Renders one group. If a side did not touch the group its content equals
  // the base and the other side wins; identical edits collapse to one; real
  // disagreement is preserved as a conflict object.
  function emit(gs, ge) {
    const g = groups.find(x => x.bStart === gs && x.bEnd === ge);
    const [os, oe, oAny] = sideRange(gs, ge, g.hunks, 'ours', mo);
    const [ts, te, tAny] = sideRange(gs, ge, g.hunks, 'theirs', mt);
    const oursSeg = oAny ? oursBlocks.slice(os, oe).map((x, k) => ({ ...x, side: 'ours', at: os + k })) : [];
    const theirsSeg = tAny ? theirsBlocks.slice(ts, te).map((x, k) => ({ ...x, side: 'theirs', at: ts + k })) : [];
    // Outcomes are decided over serialized key arrays rather than joined
    // text. Keys carry media fingerprints, so an inserted picture paragraph
    // (whose text is empty) is not mistaken for no insertion at all, and an
    // empty segment can never read as equal to a segment of empty blocks.
    const keysOf = (seg) => JSON.stringify(seg.map(x => x.key ?? x.text));
    const baseKeys = JSON.stringify(bT.slice(gs, ge));
    const oursKeys = keysOf(oursSeg);
    const theirsKeys = keysOf(theirsSeg);
    const oursChanged = g.hunks.some(h => h.side === 'ours');
    const theirsChanged = g.hunks.some(h => h.side === 'theirs');
    if (oursKeys === theirsKeys) {
      // Both sides made the same change. The wording is settled, but each
      // side may have left different notes on it, so the other reading rides
      // along here too wherever the two segments line up block for block.
      out.push(...oursSeg.map((x, k) => ({
        ...x, origin: 'both',
        theirsXml: theirsSeg.length === oursSeg.length ? theirsSeg[k].xml : null,
      })));
    } else if (!oursChanged || oursKeys === baseKeys) {
      out.push(...theirsSeg.map(x => ({ ...x, origin: 'theirs' })));
    } else if (!theirsChanged || theirsKeys === baseKeys) {
      out.push(...oursSeg.map(x => ({ ...x, origin: 'ours' })));
    } else {
      const conflict = {
        index: out.length,
        base: bT.slice(gs, ge),
        ours: oursSeg.map(x => ({ ...x, origin: 'ours' })),
        theirs: theirsSeg.map(x => ({ ...x, origin: 'theirs' })),
      };
      conflicts.push(conflict);
      out.push({ conflict });
    }
  }

  // Walk the base, copying stable blocks (in the ours reading, so the target
  // branch's formatting survives) and rendering each group where it starts.
  let p = 0;
  let gi = 0;
  while (p <= bT.length) {
    while (gi < groups.length && groups[gi].bStart === p) {
      emit(groups[gi].bStart, groups[gi].bEnd);
      p = Math.max(p, groups[gi].bEnd);
      gi++;
    }
    if (p >= bT.length) break;
    if (gi < groups.length && groups[gi].bStart === p) continue;
    const oursIdx = mo.get(p);
    const theirsIdx = mt.get(p);
    // The other side's reading of this same paragraph rides along. The block
    // itself is still taken in our reading, so formatting on this side
    // survives; what the other reading is needed for is anything it carries
    // that ours does not, such as a comment somebody left without changing a
    // word. Without this the paragraph looks unchanged, our copy wins, and
    // their note is gone with no trace that it ever existed.
    out.push({
      ...(oursIdx !== undefined ? oursBlocks[oursIdx] : baseBlocks[p]),
      origin: 'base',
      theirsXml: theirsIdx !== undefined ? theirsBlocks[theirsIdx].xml : null,
    });
    p++;
  }

  return { merged: out, conflicts };
}
