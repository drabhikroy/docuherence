// settle.js
// Tracked changes, read and decided inside Docuherence. A combine that found
// a disagreement, a colleague's work arriving marked, and a file that came
// back from Word with Track Changes on all carry the same markup: inserted
// text inside w:ins, removed text inside w:del, each with an author. This
// finds those changes, groups the ones that sit together, and applies a
// decision to each group, so a person can settle them here as well as with
// Word's own Accept and Reject buttons.
//
// Decisions follow Word's meaning exactly. Accepting keeps inserted text and
// drops removed text; rejecting does the opposite. A paragraph whose mark was
// inserted disappears when the insertion is rejected, and one whose mark was
// removed disappears when the removal is accepted. Markup whose effect cannot
// be reproduced faithfully here (moved text, tracked formatting, a removed
// paragraph mark with text still in front of it) is reported as needing
// Word, and is never rewritten.

import { readDocx, buildDocx, decodeEntities } from './docx.js';

// Revision markup this module does not rewrite. Each of these changes more
// than the words, and getting one wrong would alter the document silently.
const OUT_OF_REACH = /<w:(?:moveFrom|moveTo|moveFromRangeStart|moveToRangeStart|rPrChange|pPrChange|sectPrChange|tblPrChange|trPrChange|tcPrChange|cellIns|cellDel|cellMerge|numberingChange)\b/;

const HAS_REVISION = /<w:(?:ins|del)\b/;

// The paragraph mark's own flag lives in the run properties of the paragraph
// properties. Read without the run level revisions that follow it.
function markFlag(blockXml) {
  const end = blockXml.indexOf('</w:pPr>');
  if (end === -1) return null;
  const ppr = blockXml.slice(0, end);
  const m = /<w:rPr>([\s\S]*?)<\/w:rPr>\s*$/.exec(ppr) || /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(ppr);
  if (!m) return null;
  const flag = /<w:(ins|del)\b[^>]*\/>/.exec(m[1]);
  return flag ? flag[1] : null;
}

function dropMarkFlag(blockXml) {
  const end = blockXml.indexOf('</w:pPr>');
  if (end === -1) return blockXml;
  const head = blockXml.slice(0, end).replace(/<w:(?:ins|del)\b[^>]*\/>/, '');
  return (head + blockXml.slice(end)).replace(/<w:rPr><\/w:rPr>/, '');
}

// A paired revision element: an opening tag that does not close itself, up to
// its own closing tag. Revisions of the same kind never nest in valid markup,
// so the first closing tag is the right one.
const PAIRED = (kind) => new RegExp(`<w:${kind}\\b(?:[^>"]|"[^"]*")*?(?<!/)>([\\s\\S]*?)</w:${kind}>`, 'g');

function plainText(xml) {
  return [...xml.matchAll(/<w:(?:t|delText)(?:\s[^>]*)?>([\s\S]*?)<\/w:(?:t|delText)>/g)]
    .map(m => decodeEntities(m[1])).join('');
}

// Applies one decision to one block. Returns the rewritten block, or the
// empty string when the decision removes the paragraph altogether.
export function decideBlock(blockXml, choice) {
  const keep = choice === 'accept' ? 'ins' : 'del';
  const drop = choice === 'accept' ? 'del' : 'ins';
  const flag = markFlag(blockXml);
  let x = blockXml;
  x = x.replace(PAIRED(drop), '');
  x = x.replace(PAIRED(keep), (_, inner) => (keep === 'del'
    ? inner.replace(/<w:delText(\s[^>]*)?>/g, '<w:t$1>').replace(/<\/w:delText>/g, '</w:t>')
    : inner));
  if (flag === drop) {
    // The paragraph itself is going. Its words went with it above, so only a
    // paragraph left empty can go cleanly. canDecide refuses the other case.
    return '';
  }
  return flag ? dropMarkFlag(x) : x;
}

// Whether a block's changes can be decided here without guessing.
export function canDecide(blockXml) {
  if (!/^<w:p[\s>]/.test(blockXml)) return false;
  if (OUT_OF_REACH.test(blockXml)) return false;
  // A removed paragraph mark with words still standing in front of it joins
  // this paragraph to the next when accepted. An inserted mark rejected does
  // the same. Joining paragraphs is Word's job.
  const flag = markFlag(blockXml);
  if (flag) {
    const choice = flag === 'del' ? 'accept' : 'reject';
    const left = decideBlock(blockXml.replace(/<w:(ins|del)\b[^>]*\/>/, ''), choice);
    if (plainText(left).trim() !== '' || /<w:(?:drawing|pict|object)\b/.test(left)) return false;
  }
  return true;
}

// The words of a block as the reader sees them with its changes laid out:
// unchanged text, inserted text, and removed text, each with its author.
export function revisionSegments(blockXml) {
  const segments = [];
  const token = /<w:(ins|del)\b((?:[^>"]|"[^"]*")*?)(\/?)>|<\/w:(ins|del)>|<w:(t|delText)(?:\s[^>]*)?>([\s\S]*?)<\/w:(?:t|delText)>|<w:tab\s*\/?>|<w:br\b[^>]*\/?>/g;
  const stack = [];
  let m;
  const push = (op, text, author) => {
    const last = segments[segments.length - 1];
    if (last && last.op === op && last.author === author) last.text += text;
    else segments.push({ op, text, author });
  };
  while ((m = token.exec(blockXml)) !== null) {
    if (m[1]) {
      if (!m[3]) {
        const author = /w:author="([^"]*)"/.exec(m[2]);
        stack.push({ kind: m[1], author: author ? decodeEntities(author[1]) : '' });
      }
    } else if (m[4]) {
      stack.pop();
    } else {
      const text = m[5] ? decodeEntities(m[6]) : (m[0].startsWith('<w:tab') ? '\t' : '\n');
      // Text removed inside someone's own unaccepted insertion reads as
      // removed: the innermost revision decides what the reader sees.
      const inner = stack[stack.length - 1];
      push(inner ? inner.kind : 'eq', text, inner ? inner.author : '');
    }
  }
  return segments;
}

// Every place in a document where a decision is waiting. Neighboring changed
// paragraphs form one group, since a sentence moved across a paragraph break
// or a rewritten passage reads as one change rather than several.
export function pendingChanges(buffer) {
  const doc = readDocx(buffer);
  const groups = [];
  let open = null;
  doc.blocks.forEach((b, index) => {
    if (!HAS_REVISION.test(b.xml)) { open = null; return; }
    if (!open) {
      open = { first: index, blocks: [], authors: new Set(), settleable: true };
      groups.push(open);
    }
    open.blocks.push(index);
    for (const a of b.xml.matchAll(/<w:(?:ins|del)\b[^>]*\bw:author="([^"]*)"/g)) open.authors.add(decodeEntities(a[1]));
    if (!canDecide(b.xml)) open.settleable = false;
  });
  return groups.map(g => {
    const xmls = g.blocks.map(i => doc.blocks[i].xml);
    const read = (choice) => xmls.map(x => decideBlock(x, choice)).filter(Boolean).map(plainText);
    // Who proposed the new wording and who held the old one. In a combine
    // the two differ; in arriving work one person did both.
    const inserted = new Set(), removed = new Set();
    for (const x of xmls) {
      for (const s of revisionSegments(x)) {
        if (s.op === 'ins' && s.author) inserted.add(s.author);
        if (s.op === 'del' && s.author) removed.add(s.author);
      }
    }
    return {
      id: `g${g.first}`,
      blocks: g.blocks,
      authors: [...g.authors],
      proposedBy: [...inserted],
      removedBy: [...removed],
      accepted: g.settleable ? read('accept') : [],
      rejected: g.settleable ? read('reject') : [],
      segments: xmls.map(revisionSegments),
      settleable: g.settleable,
    };
  });
}

// Applies decisions, given as a map from group id to 'accept' or 'reject',
// and returns the new package. Groups not named are left exactly as they
// are, and so is any group whose changes cannot be decided here. Returns
// null when nothing was decided.
export function settleChanges(buffer, decisions) {
  const doc = readDocx(buffer);
  const groups = pendingChanges(buffer);
  const choiceFor = new Map();
  for (const g of groups) {
    const choice = decisions[g.id];
    if (!g.settleable || (choice !== 'accept' && choice !== 'reject')) continue;
    for (const i of g.blocks) choiceFor.set(i, choice);
  }
  if (!choiceFor.size) return null;
  const out = [];
  doc.blocks.forEach((b, i) => {
    const xml = choiceFor.has(i) ? decideBlock(b.xml, choiceFor.get(i)) : b.xml;
    if (xml) out.push(xml);
  });
  // A body with no paragraph at all is not a valid document.
  if (!out.length) out.push('<w:p/>');
  return buildDocx(doc, out);
}
