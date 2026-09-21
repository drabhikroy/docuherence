// tracked.js
// Rewrites a version of a document as the version before it plus one
// person's changes, marked as Word tracked changes: removed text struck
// through, added text underlined, each attributed to the author. Used when a
// colleague's work arrives without any conflict, so the reader can see what
// changed and accept or reject it in their editor.
//
// Only changed words are marked. A rewritten paragraph appears once with the
// difference inside it, not once struck out and again in full below.

import { readDocx, buildDocx, wrapTracked, wordLevelConflict } from './docx.js';
import { compareBlocks, similarity } from './diff.js';
import { createTransplanter } from './transplant.js';

// Below this similarity two paired paragraphs are treated as unrelated rather
// than as one paragraph edited. A word-level diff between unrelated text marks
// every common word and is unreadable. The merge uses the same threshold.
const SAME_PARAGRAPH = 0.35;

// Returns the longest subsequence of paired paragraphs whose old positions
// increase along with their new ones. These can be marked in place. The input
// is sorted by new position, so this is a longest increasing subsequence over
// the old positions, found with patience sorting and back links.
function longestRunInOrder(paired) {
  const piles = [];
  const backLink = new Array(paired.length).fill(-1);
  const endsAt = [];
  for (let i = 0; i < paired.length; i++) {
    const a = paired[i].a;
    let lo = 0, hi = piles.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (paired[endsAt[mid]].a < a) lo = mid + 1; else hi = mid;
    }
    if (lo > 0) backLink[i] = endsAt[lo - 1];
    endsAt[lo] = i;
    piles[lo] = a;
  }
  const out = [];
  let at = endsAt.length ? endsAt[endsAt.length - 1] : -1;
  while (at !== -1) { out.push(paired[at]); at = backLink[at]; }
  return out.reverse();
}

// Returns newBuffer with everything that differs from baseBuffer marked as a
// tracked change by author. Returns null if either version cannot be read or
// nothing differs; the caller then uses newBuffer unmarked.
export function markChanges(baseBuffer, newBuffer, author) {
  let base, next;
  try {
    base = readDocx(baseBuffer);
    next = readDocx(newBuffer);
  } catch {
    return null;
  }

  const { rows } = compareBlocks(base.blocks, next.blocks);
  if (!rows.some(r => r.type !== 'same')) return null;

  // Removed blocks come from the older package and may reference parts, such
  // as pictures, that the newer package lacks, so they go through the same
  // transplanter the merge uses.
  const tp = createTransplanter(next.zip, base.zip);

  let id = 5000;
  const step = () => (id += 500);

  // The output must satisfy both halves of what a tracked change promises:
  // accepting every mark yields the new version, and rejecting every mark
  // yields the old one.
  //
  // A paragraph marked in place satisfies both only if it keeps its position
  // relative to its neighbours. Paragraphs that moved, including two that
  // swapped, must instead appear as a removal at the old position and an
  // insertion at the new one. The paragraphs kept in place are the longest
  // run whose order is the same in both versions, which minimises how many
  // have to be shown twice.
  //
  // The output follows the order of the new version. Each removed paragraph
  // is placed immediately before the surviving paragraph that followed it in
  // the old version.
  const paired = rows.filter(r => r.a !== undefined && r.b !== undefined)
    .sort((x, y) => x.b - y.b);
  const keep = new Set(longestRunInOrder(paired).map(r => r.b));

  const byNew = new Map();
  const removals = [];
  for (const row of rows) {
    if (row.type === 'deleted' || row.type === 'movedFrom') { removals.push(row); continue; }
    if (row.a !== undefined && row.b !== undefined && !keep.has(row.b)) {
      removals.push({ type: 'deleted', a: row.a });
      byNew.set(row.b, { type: 'inserted', b: row.b });
      continue;
    }
    if (row.b !== undefined) byNew.set(row.b, row);
  }
  removals.sort((x, y) => x.a - y.a);

  const out = [];
  let nextRemoval = 0;
  const flushRemovalsBefore = (oldIndex) => {
    while (nextRemoval < removals.length
           && (oldIndex === undefined || removals[nextRemoval].a < oldIndex)) {
      const gone = tp.remapBlock(base.blocks[removals[nextRemoval].a].xml);
      const marked = wrapTracked(gone, 'del', author, step());
      if (marked) out.push(marked);
      nextRemoval++;
    }
  };

  for (let b = 0; b < next.blocks.length; b++) {
    const row = byNew.get(b);
    if (!row) { out.push(next.blocks[b].xml); continue; }

    if (row.a !== undefined) flushRemovalsBefore(row.a);

    if (row.type === 'same' || row.type === 'commented') {
      // A paragraph whose only change is a comment keeps its text unmarked.
      out.push(next.blocks[b].xml);
      continue;
    }

    if (row.type === 'inserted' || row.type === 'movedTo') {
      out.push(wrapTracked(next.blocks[b].xml, 'ins', author, step()) || next.blocks[b].xml);
      continue;
    }

    // An edited paragraph. The removal and the insertion are both the work of
    // one person, so both carry the same author. (In a merge they come from
    // two people.)
    const before = base.blocks[row.a];
    const after = next.blocks[b];
    const word = similarity(before.text, after.text) >= SAME_PARAGRAPH
      ? wordLevelConflict(before.xml, tp.remapBlock(after.xml), author, author, step())
      : null;
    if (word) { out.push(word); continue; }

    // The paragraph contains something that cannot be split at a character
    // offset, such as a picture or a field, or the two versions are too
    // different to diff by word. Mark the whole old paragraph as removed and
    // the whole new one as added.
    const gone = wrapTracked(tp.remapBlock(before.xml), 'del', author, step());
    const added = wrapTracked(after.xml, 'ins', author, step());
    if (gone) out.push(gone);
    out.push(added || after.xml);
  }

  // Paragraphs removed from the end have no following paragraph, so they go
  // last.
  flushRemovalsBefore(undefined);

  tp.finalize();
  try {
    return buildDocx(next, out);
  } catch {
    return null;
  }
}
