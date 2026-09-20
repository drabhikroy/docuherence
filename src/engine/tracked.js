// tracked.js
// Rewrites one version of a document as the previous version plus that
// person's changes, marked the way Word marks its own: deletions struck
// through, insertions underlined, both carrying the name of whoever made
// them. It is what a reader sees after Combine, applied to work that never
// disagreed with anything and so never went through a merge at all.
//
// The whole point is that only the words that changed are marked. A
// paragraph somebody rewrote appears once, with the difference inside it,
// rather than once struck out and once again underneath. A person reading
// their document should be able to see what a colleague did without reading
// the whole thing twice.

import { readDocx, buildDocx, wrapTracked, wordLevelConflict } from './docx.js';
import { compareBlocks, similarity } from './diff.js';
import { createTransplanter } from './transplant.js';

// Below this the two paragraphs are not one paragraph edited, they are two
// unrelated ones that a comparison happened to pair. Marking word by word
// across that pairing produces a jumble of shared articles and prepositions
// and reads as though both people wrote nonsense. The same threshold the
// merge uses, for the same reason.
const SAME_PARAGRAPH = 0.35;

// Returns a docx whose content is newBuffer, with everything that differs
// from baseBuffer marked as a tracked change by author. Returns null when the
// two cannot be compared, and the caller then uses newBuffer as it stands:
// marking is a courtesy, and a document nobody can open is not one.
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

  // Blocks that were removed come from the older package, which may hold
  // pictures and other parts the newer one no longer has. They travel the
  // same road a merge sends them down.
  const tp = createTransplanter(next.zip, base.zip);

  let id = 5000;
  const step = () => (id += 500);
  const out = [];

  for (const row of rows) {
    if (row.type === 'same' || row.type === 'commented') {
      // A paragraph that only gained or lost a comment keeps its words
      // exactly as they are. Marking it would strike out a sentence nobody
      // touched, which is a lie about what happened.
      out.push(next.blocks[row.b].xml);
      continue;
    }

    if (row.type === 'inserted' || row.type === 'movedTo') {
      out.push(wrapTracked(next.blocks[row.b].xml, 'ins', author, step())
        || next.blocks[row.b].xml);
      continue;
    }

    if (row.type === 'deleted' || row.type === 'movedFrom') {
      // A paragraph that is gone has to stay visible to be struck through, so
      // it is carried over from the older version and marked as removed.
      const old = tp.remapBlock(base.blocks[row.a].xml);
      const marked = wrapTracked(old, 'del', author, step());
      if (marked) out.push(marked);
      continue;
    }

    // An edited paragraph. Both sides of the change belong to the same
    // person: they took out those words and put these ones in, so the
    // deletion and the insertion carry one name, unlike a merge where the two
    // readings come from two people.
    const before = base.blocks[row.a];
    const after = next.blocks[row.b];
    const word = similarity(before.text, after.text) >= SAME_PARAGRAPH
      ? wordLevelConflict(before.xml, tp.remapBlock(after.xml), author, author, step())
      : null;
    if (word) { out.push(word); continue; }

    // The paragraph holds something that cannot be cut at a character offset,
    // such as a picture or a field, or the two readings are too far apart to
    // pair word by word. Both are kept whole, which is coarse but true.
    const gone = wrapTracked(tp.remapBlock(before.xml), 'del', author, step());
    const added = wrapTracked(after.xml, 'ins', author, step());
    if (gone) out.push(gone);
    out.push(added || after.xml);
  }

  tp.finalize();
  try {
    return buildDocx(next, out);
  } catch {
    return null;
  }
}
