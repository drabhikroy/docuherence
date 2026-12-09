// diff.js
// Comparison logic, at two levels: whole blocks (paragraphs and tables) and
// words within a changed pair of blocks. The two XML bodies are compared
// directly, so changes are found whether or not Track Changes was on.

// Myers greedy diff over arrays of strings. Returns an edit script of
// { op: 'eq' | 'del' | 'ins', a, b } entries indexed into both inputs.
// Above this many edits the search stops and the two sides are reported as a
// single replacement. The algorithm stores its frontier at every step, so
// memory grows with the square of the number of edits; on a fully rewritten
// document that is enough to exhaust memory.
const MAX_EDITS = 3000;

// Above this similarity a nearby deletion and insertion are one edited
// paragraph. Paragraphs far apart must clear the higher bar to be read as one
// paragraph moved and edited, since distance makes a coincidence likelier.
export const SAME_PARAGRAPH = 0.35;
const MOVED_AND_EDITED = 0.5;

export function myersDiff(a, b) {
  const n = a.length, m = b.length;
  const max = n + m;
  if (max === 0) return [];
  // The frontier V is indexed by diagonal k, from -d to d at step d. It is
  // held in one typed array shifted by an offset, and only the part a step
  // can reach is saved for the walk back, so memory grows with the square of
  // the number of edits rather than with the square of the document.
  const limit = Math.min(max, MAX_EDITS);
  const offset = limit + 1;
  const v = new Int32Array(2 * offset + 2);
  const trace = [];
  let dFound = -1;
  outer:
  for (let d = 0; d <= limit; d++) {
    trace.push(v.slice(offset - d - 1, offset + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
        x = v[offset + k + 1];
      } else {
        x = v[offset + k - 1] + 1;
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[offset + k] = x;
      if (x >= n && y >= m) { dFound = d; break outer; }
    }
  }
  if (dFound === -1) {
    // Past the limit the two sides are reported as one replacement.
    const whole = [];
    for (let i = 0; i < n; i++) whole.push({ op: 'del', a: i });
    for (let j = 0; j < m; j++) whole.push({ op: 'ins', b: j });
    return whole;
  }
  // Walk back through the saved frontiers to recover the actual script. The
  // frontier saved at step d starts at diagonal -d - 1.
  const at = (d, k) => trace[d][k + d + 1];
  const script = [];
  let x = n, y = m;
  for (let d = dFound; d > 0; d--) {
    const k = x - y;
    let prevK;
    if (k === -d || (k !== d && at(d, k - 1) < at(d, k + 1))) {
      prevK = k + 1;
    } else {
      prevK = k - 1;
    }
    const prevX = at(d, prevK);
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

// Similarity between two texts, from 0 for nothing shared to 1 for the same
// words, used to decide whether a deletion and an insertion near each other
// are really one edited paragraph.
//
// The measure is the Jaccard index over the set of words (Jaccard, 1912),
// ignoring case and punctuation, so "line" and "line," match and one added
// comma cannot turn a small edit into a delete plus an insert. Words alone are
// too coarse for short paragraphs, though: changing one word of "Hello world"
// leaves one word in three shared, which reads as unrelated. Below SHORT words
// the Jaccard index over character pairs is taken as well, and the higher of
// the two counts. That is the q-gram similarity of Ukkonen (1992) with q = 2,
// and it sees "Budget" and "Budgets" as nearly the same. It is kept to short
// text because in long English text common pairs such as "th" and "he" make
// any two paragraphs look alike.
const SHORT = 8;
const featureCache = new Map();

function features(text) {
  let f = featureCache.get(text);
  if (f) return f;
  const strip = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const words = new Set(tokenize(text).map(strip).filter(Boolean));
  let pairs = null;
  if (words.size < SHORT) {
    const flat = [...words].join(' ');
    pairs = new Set();
    for (let i = 0; i + 1 < flat.length; i++) pairs.add(flat.slice(i, i + 2));
  }
  f = { words, pairs };
  // The cache serves one comparison at a time and is cleared between them,
  // so its size is bounded by the documents being compared.
  featureCache.set(text, f);
  return f;
}

function jaccard(a, b) {
  if (a.size === 0 && b.size === 0) return 1;
  let inter = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const t of small) if (large.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

export function similarity(a, b) {
  const fa = features(a), fb = features(b);
  const byWords = jaccard(fa.words, fb.words);
  if (!fa.pairs || !fb.pairs) return byWords;
  return Math.max(byWords, jaccard(fa.pairs, fb.pairs));
}

// How many insertions each deletion in one run is weighed against. The
// nearest ones by position come first, which is where an edited paragraph
// almost always lands. Without a limit a fully rewritten document of a few
// thousand paragraphs takes minutes to compare.
const PAIRING_WINDOW = 120;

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
      // Identical text can still hide a change: a comment added or removed.
      // Comments carry no body text, so they are compared separately.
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
    // A run of thousands of changes on each side, as in a rewritten document,
    // narrows the window so the whole pass stays near a quarter of a million
    // comparisons.
    const reach = Math.max(16, Math.min(PAIRING_WINDOW, Math.floor(250000 / Math.max(1, dels.length))));
    dels.forEach((da, k) => {
      // The insertion at the same relative place in the run, and those around it.
      const middle = inss.length ? Math.round((k / Math.max(1, dels.length)) * inss.length) : 0;
      const from = Math.max(0, Math.round(middle - reach / 2));
      const to = Math.min(inss.length, from + reach);
      let best = -1, bestSim = SAME_PARAGRAPH;
      for (let j = from; j < to; j++) {
        const ib = inss[j];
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
    });
    for (const ib of inss) {
      if (!usedIns.has(ib)) rows.push({ type: 'inserted', b: ib, text: bTexts[ib] });
    }
  }
  // A paragraph deleted in one place and inserted verbatim in another is a
  // move. Marking it as such saves the reader from re-reading it twice.
  const delRows = rows.filter(r => r.type === 'deleted' && r.text.trim());
  const insRows = rows.filter(r => r.type === 'inserted' && r.text.trim());
  // Each insertion can be the destination of only one move. If a line
  // appears twice, both deletions would otherwise claim the same insertion.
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
  // second pairing pass across the whole document, at a stricter bar.
  //
  // Candidates are found through the words they share. Two texts scoring
  // above one half by words share more than half the words of either, so
  // among any (n / 2 + 1) words of a deleted paragraph at least one is in its
  // match. Looking up only that many of its rarest words finds every possible
  // match without weighing it against the whole document. Short paragraphs
  // can also match on character pairs alone, so they are weighed against the
  // short insertions near its old position as well.
  const leftovers = rows.filter(r => r.type === 'inserted' && r.text.trim());
  const byWord = new Map();
  for (const r of leftovers) {
    for (const w of features(r.text).words) {
      if (!byWord.has(w)) byWord.set(w, []);
      byWord.get(w).push(r);
    }
  }
  // Short insertions in document order, so the ones near a deleted
  // paragraph's old position can be found by halving.
  const shortOnes = leftovers.filter(r => features(r.text).pairs).sort((x, y) => x.b - y.b);
  const scale = oldBlocks.length ? newBlocks.length / oldBlocks.length : 1;
  const nearby = (a) => {
    const want = a * scale;
    let lo = 0, hi = shortOnes.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (shortOnes[mid].b < want) lo = mid + 1; else hi = mid; }
    return shortOnes.slice(Math.max(0, lo - PAIRING_WINDOW / 2), lo + PAIRING_WINDOW / 2);
  };
  const taken = new Set();
  for (const d of rows.filter(r => r.type === 'deleted' && r.text.trim())) {
    const f = features(d.text);
    const rare = [...f.words].sort((x, y) => (byWord.get(x)?.length || 0) - (byWord.get(y)?.length || 0))
      .slice(0, Math.floor(f.words.size / 2) + 1);
    const candidates = new Set();
    for (const w of rare) for (const r of byWord.get(w) || []) candidates.add(r);
    if (f.pairs) for (const r of nearby(d.a)) candidates.add(r);
    let best = null, bestSim = MOVED_AND_EDITED;
    for (const r of candidates) {
      if (taken.has(r)) continue;
      const s = similarity(d.text, r.text);
      if (s > bestSim) { bestSim = s; best = r; }
    }
    if (best) {
      taken.add(best);
      d.type = 'edited';
      d.relocated = true;
      d.b = best.b;
      d.segments = wordDiff(d.text, best.text);
    }
  }
  const remaining = rows.filter(r => !taken.has(r));
  rows.length = 0;
  rows.push(...remaining);
  featureCache.clear();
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
