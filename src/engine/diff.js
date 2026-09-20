// diff.js
// Comparison logic. Docuherence compares documents at two grains: whole blocks
// (paragraphs and tables) and words within a changed pair of blocks. This is
// how a reader sees changes even when nobody turned on Track Changes: the two
// XML bodies are compared directly, as Simul Docs does, so nothing is missed.

// Myers greedy diff over arrays of strings. Returns an edit script of
// { op: 'eq' | 'del' | 'ins', a, b } entries indexed into both inputs.
// Above this many edits the search is abandoned and the two sides are reported
// as one wholesale replacement. The algorithm keeps a copy of its frontier for
// every step so it can walk back, which costs memory proportional to the square
// of the number of edits. On a document someone rewrote from top to bottom that
// grows fast enough to take the application down, and a comparison that never
// returns is worse than a coarse one that does.
const MAX_EDITS = 3000;

export function myersDiff(a, b) {
  const n = a.length, m = b.length;
  const max = n + m;
  if (max === 0) return [];
  const v = new Map([[1, 0]]);
  const trace = [];
  let dFound = -1;
  outer:
  for (let d = 0; d <= max; d++) {
    trace.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && (v.get(k - 1) ?? 0) < (v.get(k + 1) ?? 0))) {
        x = v.get(k + 1) ?? 0;
      } else {
        x = (v.get(k - 1) ?? 0) + 1;
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v.set(k, x);
      if (x >= n && y >= m) { dFound = d; break outer; }
    }
    if (d >= MAX_EDITS) {
      const whole = [];
      for (let i = 0; i < n; i++) whole.push({ op: 'del', a: i });
      for (let j = 0; j < m; j++) whole.push({ op: 'ins', b: j });
      return whole;
    }
  }
  // Backtrack through the saved frontier to recover the actual script.
  const script = [];
  let x = n, y = m;
  for (let d = dFound; d > 0; d--) {
    const vPrev = trace[d];
    const k = x - y;
    let prevK;
    if (k === -d || (k !== d && (vPrev.get(k - 1) ?? 0) < (vPrev.get(k + 1) ?? 0))) {
      prevK = k + 1;
    } else {
      prevK = k - 1;
    }
    const prevX = vPrev.get(prevK) ?? 0;
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) { x--; y--; script.push({ op: 'eq', a: x, b: y }); }
    if (x === prevX) { y--; script.push({ op: 'ins', b: y }); }
    else { x--; script.push({ op: 'del', a: x }); }
  }
  while (x > 0 && y > 0) { x--; y--; script.push({ op: 'eq', a: x, b: y }); }
  while (x > 0) { x--; script.push({ op: 'del', a: x }); }
  while (y > 0) { y--; script.push({ op: 'ins', b: y }); }
  return script.reverse();
}

export function tokenize(text) {
  return text.match(/\S+|\s+/g) || [];
}

// Word level diff for a changed paragraph pair. Whitespace tokens ride along
// so reassembled segments read naturally in the compare view.
export function wordDiff(oldText, newText) {
  const a = tokenize(oldText), b = tokenize(newText);
  const script = myersDiff(a, b);
  const segments = [];
  for (const step of script) {
    const text = step.op === 'ins' ? b[step.b] : a[step.a];
    const last = segments[segments.length - 1];
    if (last && last.op === step.op) last.text += text;
    else segments.push({ op: step.op, text });
  }
  return segments;
}

// Similarity between two texts by token overlap, used to decide whether a
// delete plus insert at the same spot is really one edited paragraph.
export function similarity(a, b) {
  // Tokens are compared without punctuation or case, so "line" and "line,"
  // count as the same word. Without this, one added comma can push two
  // versions of a paragraph below the pairing threshold and turn a small
  // edit into an unrelated delete plus insert.
  const strip = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const sa = new Set(tokenize(a).map(strip).filter(Boolean));
  const sb = new Set(tokenize(b).map(strip).filter(Boolean));
  if (sa.size === 0 && sb.size === 0) return 1;
  let inter = 0;
  for (const t of sa) if (sb.has(t)) inter++;
  return inter / (sa.size + sb.size - inter);
}

// The comments a block points at, by the number the document knows them by.
// Read with a regular expression rather than by asking the docx reader,
// because that reader already leans on this file and the two must not lean on
// each other.
function commentsOn(block) {
  const ids = new Set();
  const xml = block && block.xml;
  if (!xml) return ids;
  for (const m of xml.matchAll(/<w:commentReference\s+w:id="(-?\d+)"/g)) ids.add(m[1]);
  return ids;
}

// Compares two block lists and produces a human oriented change list:
// unchanged, edited (with word segments), inserted, deleted, moved.
export function compareBlocks(oldBlocks, newBlocks) {
  const aTexts = oldBlocks.map(b => b.text);
  const bTexts = newBlocks.map(b => b.text);
  // Keys fold in a fingerprint of pictures and objects, so replacing an
  // image inside otherwise identical text still surfaces as a change.
  const aKeys = oldBlocks.map(b => b.key ?? b.text);
  const bKeys = newBlocks.map(b => b.key ?? b.text);
  const script = myersDiff(aKeys, bKeys);
  const rows = [];
  let i = 0;
  while (i < script.length) {
    if (script[i].op === 'eq') {
      const a = script[i].a, b = script[i].b;
      // A paragraph whose words are untouched can still have changed: somebody
      // may have left a comment on it. Comments are not text and carry no
      // text, so every measure of difference here read such a version as
      // nothing at all: no added, no removed, no edited, above a version that
      // plainly said somebody had done something.
      const gained = commentsOn(newBlocks[b]), lost = commentsOn(oldBlocks[a]);
      const added = [...gained].filter(id => !lost.has(id)).length;
      const removed = [...lost].filter(id => !gained.has(id)).length;
      if (added || removed) {
        rows.push({
          type: 'commented', a, b, text: aTexts[a], added, removed,
          // The numbers of the comments that arrived, so a caller holding the
          // package can say what they ask rather than only that they exist.
          addedIds: [...gained].filter(id => !lost.has(id)),
        });
      } else {
        rows.push({ type: 'same', a, b, text: aTexts[a] });
      }
      i++;
      continue;
    }
    // Collect one contiguous run of deletes and inserts, then pair them up.
    const dels = [], inss = [];
    while (i < script.length && script[i].op !== 'eq') {
      if (script[i].op === 'del') dels.push(script[i].a);
      else inss.push(script[i].b);
      i++;
    }
    const usedIns = new Set();
    for (const da of dels) {
      let best = -1, bestSim = 0.35;
      for (const ib of inss) {
        if (usedIns.has(ib)) continue;
        const s = similarity(aTexts[da], bTexts[ib]);
        if (s > bestSim) { bestSim = s; best = ib; }
      }
      if (best !== -1) {
        usedIns.add(best);
        const segments = wordDiff(aTexts[da], bTexts[best]);
        const mediaOnly = aTexts[da] === bTexts[best];
        rows.push({ type: 'edited', a: da, b: best, segments, mediaOnly });
      } else {
        rows.push({ type: 'deleted', a: da, text: aTexts[da] });
      }
    }
    for (const ib of inss) {
      if (!usedIns.has(ib)) rows.push({ type: 'inserted', b: ib, text: bTexts[ib] });
    }
  }
  // A paragraph deleted in one place and inserted verbatim in another is a
  // move. Marking it as such saves the reader from re-reading it twice.
  const delRows = rows.filter(r => r.type === 'deleted' && r.text.trim());
  const insRows = rows.filter(r => r.type === 'inserted' && r.text.trim());
  // Each insertion can be the destination of one move only. Without this, a
  // document repeating the same line twice had both deletions claim the same
  // insertion, and the second pairing overwrote the first.
  const claimed = new Set();
  for (const d of delRows) {
    const match = insRows.find(r =>
      r.type === 'inserted' && r.text === d.text && !claimed.has(r));
    if (match) {
      claimed.add(match);
      d.type = 'movedFrom'; match.type = 'movedTo'; match.pair = d.a; d.pair = match.b;
    }
  }
  // A paragraph that moved AND changed still deserves to read as one edit
  // rather than an unrelated delete and insert far apart, so leftovers get a
  // second pairing pass across the whole document.
  for (const d of rows.filter(r => r.type === 'deleted' && r.text.trim())) {
    let best = null, bestSim = 0.5;
    for (const r of rows) {
      if (r.type !== 'inserted' || !r.text.trim()) continue;
      const s = similarity(d.text, r.text);
      if (s > bestSim) { bestSim = s; best = r; }
    }
    if (best) {
      d.type = 'edited';
      d.relocated = true;
      d.b = best.b;
      d.segments = wordDiff(d.text, best.text);
      rows.splice(rows.indexOf(best), 1);
    }
  }
  const stats = { inserted: 0, deleted: 0, edited: 0, moved: 0, commented: 0 };
  for (const r of rows) {
    if (r.type === 'inserted') stats.inserted++;
    else if (r.type === 'deleted') stats.deleted++;
    else if (r.type === 'edited') stats.edited++;
    else if (r.type === 'movedTo') stats.moved++;
    else if (r.type === 'commented') stats.commented += r.added + r.removed;
  }
  return { rows, stats };
}
