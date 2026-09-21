// docx.js
// Reads and writes the parts of a .docx package that Docuherence cares about.
// A .docx file is a zip archive. The document body lives in word/document.xml
// as a flat sequence of block elements (w:p paragraphs, w:tbl tables, and a
// trailing w:sectPr). Docuherence treats each top level block as the unit of
// comparison and merging, which keeps formatting intact because blocks travel
// as raw XML fragments rather than reconstructed markup.

import AdmZip from 'adm-zip';
import crypto from 'node:crypto';
import { wordDiff } from './diff.js';

const BLOCK_TAGS = new Set(['w:p', 'w:tbl', 'w:sdt', 'w:sectPr']);

// Scans XML and returns the name of the tag starting at position i (just past '<').
function tagNameAt(xml, i) {
  let j = i;
  while (j < xml.length && !' \t\r\n/>'.includes(xml[j])) j++;
  return xml.slice(i, j);
}

// Splits the inner XML of w:body into top level block fragments. The scanner
// tracks element depth so paragraphs nested inside tables stay inside their
// table block instead of being split out.
export function splitBody(bodyXml) {
  return splitBodyPieces(bodyXml).filter(b => BLOCK_TAGS.has(tagNameAt(b, 1)));
}

// Every top level piece of the body in order, blocks and strays alike.
function splitBodyPieces(bodyXml) {
  const blocks = [];
  let i = 0;
  const n = bodyXml.length;
  while (i < n) {
    const lt = bodyXml.indexOf('<', i);
    if (lt === -1) break;
    // A comment or a processing instruction. A comment ends at its own
    // closing sequence, not at the first angle bracket, which may well sit
    // inside the text of the comment itself.
    if (bodyXml[lt + 1] === '!' || bodyXml[lt + 1] === '?') {
      const isComment = bodyXml.startsWith('<!--', lt);
      const close = isComment ? bodyXml.indexOf('-->', lt) : bodyXml.indexOf('>', lt);
      const end = close === -1 ? n : close + (isComment ? 3 : 1);
      blocks.push(bodyXml.slice(lt, end));
      i = end;
      continue;
    }
    const name = tagNameAt(bodyXml, lt + 1);
    const selfClose = bodyXml.indexOf('>', lt);
    // Self closing block such as <w:p/> is complete on its own.
    if (bodyXml[selfClose - 1] === '/') {
      blocks.push(bodyXml.slice(lt, selfClose + 1));
      i = selfClose + 1;
      continue;
    }
    // Walk forward until the matching close tag at depth zero is found.
    let depth = 1;
    let j = selfClose + 1;
    while (depth > 0 && j < n) {
      const nlt = bodyXml.indexOf('<', j);
      if (nlt === -1) { j = n; break; }
      if (bodyXml[nlt + 1] === '/') {
        const closer = tagNameAt(bodyXml, nlt + 2);
        j = bodyXml.indexOf('>', nlt) + 1;
        if (closer === name) depth--;
      } else if (bodyXml[nlt + 1] === '!' || bodyXml[nlt + 1] === '?') {
        j = bodyXml.indexOf('>', nlt) + 1;
      } else {
        const opener = tagNameAt(bodyXml, nlt + 1);
        const end = bodyXml.indexOf('>', nlt);
        j = end + 1;
        if (bodyXml[end - 1] !== '/' && opener === name) depth++;
      }
    }
    blocks.push(bodyXml.slice(lt, j));
    i = j;
  }
  return blocks;
}

// The body contains elements that are not blocks: markers for bookmarks that
// span several paragraphs, permission ranges, proofing marks, and XML
// comments. They carry no text, but dropping them breaks bookmarks and every
// cross reference that points at one.
//
// Each is attached to the end of the block before it, so it survives a
// rebuild and moves with that block. Anything before the first block is
// returned separately so the caller can put it back after the body tag.
function attachStrays(pieces) {
  const blocks = [];
  let leading = '';
  for (const piece of pieces) {
    if (BLOCK_TAGS.has(tagNameAt(piece, 1))) { blocks.push(piece); continue; }
    if (blocks.length) blocks[blocks.length - 1] += piece;
    else leading += piece;
  }
  return { blocks, leading };
}

// The same scan, with whatever sits before the first block handed back rather
// than folded in. Used when the document is going to be rebuilt.
export function scanBody(bodyXml) {
  return attachStrays(splitBodyPieces(bodyXml));
}

const XML_ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };

export function decodeEntities(s) {
  return s.replace(/&(amp|lt|gt|quot|apos);/g, m => XML_ENTITIES[m])
          .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
          .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

export function encodeEntities(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Escapes a value for use inside an attribute. Quotation marks must be
// escaped here too: an author name containing one would otherwise end the
// attribute and produce a file Word cannot open.
export function encodeAttr(s) {
  return encodeEntities(s).replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

// Pulls readable text out of one block fragment. Tabs and line breaks become
// spaces so word level diffs stay stable across whitespace variants.
export function blockText(blockXml) {
  let out = '';
  // w:delText holds text deleted under Track Changes; it still reads as
  // content here so tracked conflicts stay searchable and comparable.
  const re = /<w:(?:t|delText)(?:\s[^>]*)?>([\s\S]*?)<\/w:(?:t|delText)>|<w:(?:tab|br|cr)\s*\/?>|<\/w:p>/g;
  let m;
  while ((m = re.exec(blockXml)) !== null) {
    out += m[1] !== undefined ? decodeEntities(m[1]) : ' ';
  }
  return out.replace(/\s+/g, ' ').trim();
}

// Loads a docx buffer and returns its block list plus a handle to the zip so
// a later write can reuse every part it does not touch (styles, media, rels).

// A diff identity for a block. Two image paragraphs read as identical when
// only their text is compared, because pictures contribute no text at all,
// so the key extends the text with a fingerprint of any media bearing
// fragments. Blocks from a shared history keep byte identical fragments,
// so unchanged content still matches across branches.
export function blockKey(blockXml, text, partHash = () => '') {
  const media = blockXml.match(/<w:(?:drawing|pict|object)[\s\S]*?<\/w:(?:drawing|pict|object)>/g);
  if (!media) return text;
  // The fragment XML alone is not enough: replacing a picture in Word keeps
  // the same rId and the same drawing markup while swapping the bytes of the
  // media part, so the referenced parts' hashes join the fingerprint.
  const refs = [...blockXml.matchAll(/\br:[A-Za-z]+="([^"]+)"/g)]
    .map(m => partHash(m[1])).join('');
  const h = crypto.createHash('sha256').update(media.join('') + refs).digest('hex').slice(0, 12);
  return text + '\u241e' + h;
}

// Builds a memoized resolver from relationship id to a short hash of the
// bytes of the part it points at, reading word/_rels/document.xml.rels.
// External targets hash their URL; unknown ids hash to the id itself.
function makePartHasher(zip) {
  let rels = null;
  const memo = new Map();
  return (id) => {
    if (memo.has(id)) return memo.get(id);
    if (!rels) {
      rels = new Map();
      const entry = zip.getEntry('word/_rels/document.xml.rels');
      if (entry) {
        const xml = zip.readAsText(entry);
        const re = /<Relationship\b([^>]*?)\/?>/g;
        let m;
        while ((m = re.exec(xml))) {
          const rid = /\bId="([^"]*)"/.exec(m[1])?.[1];
          const target = /\bTarget="([^"]*)"/.exec(m[1])?.[1];
          const external = /\bTargetMode="External"/.test(m[1]);
          if (rid && target) rels.set(rid, { target, external });
        }
      }
    }
    const rel = rels.get(id);
    let out;
    if (!rel) out = id;
    else if (rel.external) out = rel.target;
    else {
      const name = rel.target.startsWith('/') ? rel.target.slice(1) : 'word/' + rel.target;
      const part = zip.getEntry(name.split('/').map(s => s === '..' ? '' : s).filter(Boolean).join('/'))
                || zip.getEntry(name);
      out = part ? crypto.createHash('sha256').update(part.getData()).digest('hex').slice(0, 10) : id;
    }
    memo.set(id, out);
    return out;
  };
}

// Reads word/comments.xml into a map from comment id to author, date, and
// text. The body only stores comment ids; the text lives in this part.
function readComments(zip) {
  const out = {};
  const entry = zip.getEntry('word/comments.xml');
  if (!entry) return out;
  const xml = zip.readAsText(entry);
  const re = /<w:comment\b([^>]*)>([\s\S]*?)<\/w:comment>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const id = /\bw:id="(-?\d+)"/.exec(m[1])?.[1];
    if (id === undefined) continue;
    out[id] = {
      author: decodeEntities(/\bw:author="([^"]*)"/.exec(m[1])?.[1] || ''),
      date: /\bw:date="([^"]*)"/.exec(m[1])?.[1] || '',
      text: [...m[2].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)]
        .map(x => decodeEntities(x[1])).join(' ').replace(/\s+/g, ' ').trim(),
    };
  }
  return out;
}

export function readDocx(buffer) {
  const zip = new AdmZip(buffer);
  const entry = zip.getEntry('word/document.xml');
  if (!entry) throw new Error('Not a Word document: word/document.xml is missing');
  const xml = zip.readAsText(entry);
  const bodyStart = xml.indexOf('<w:body');
  const bodyClose = xml.lastIndexOf('</w:body>');
  // A file read partway through a save may have document.xml without a
  // complete body. Refuse it rather than record a damaged version.
  if (bodyStart === -1 || bodyClose === -1 || bodyClose < bodyStart) {
    throw new Error('Not a readable Word document: the body is missing or incomplete');
  }
  const bodyOpenEnd = xml.indexOf('>', bodyStart) + 1;
  const bodyXml = xml.slice(bodyOpenEnd, bodyClose);
  const { blocks: all, leading } = scanBody(bodyXml);
  const hasher = makePartHasher(zip);
  const sectPr = all.find(b => tagNameAt(b, 1) === 'w:sectPr') || '';
  const blocks = all.filter(b => tagNameAt(b, 1) !== 'w:sectPr')
                    .map(x => { const text = blockText(x); return { xml: x, text, key: blockKey(x, text, hasher) }; });
  return {
    zip,
    // Anything that sat before the first block rejoins the body opening tag,
    // which is the one place it can be put back without a block to follow.
    prefix: xml.slice(0, bodyOpenEnd) + leading,
    suffix: xml.slice(bodyClose),
    sectPr, blocks, comments: readComments(zip),
  };
}

// Removes fragments that point at package parts the shell document may not
// contain. Merges splice paragraphs from a second document into the shell of
// the first, so images and relationship ids from the donor cannot resolve.
// Dropping drawings and unwrapping hyperlinks keeps the merged file valid.
export function sanitizeForeignBlock(blockXml) {
  let x = blockXml.replace(/<w:drawing[\s\S]*?<\/w:drawing>/g, '')
                  .replace(/<w:pict[\s\S]*?<\/w:pict>/g, '')
                  .replace(/<w:object[\s\S]*?<\/w:object>/g, '');
  x = x.replace(/<w:hyperlink(?:\s[^>]*)?>/g, '').replace(/<\/w:hyperlink>/g, '');
  // Style references to the shell's style part are usually shared names such
  // as Heading1, so those stay. Numbering ids may drift; acceptable for v0.1.
  return x;
}

// Writes a new docx using shellDoc's package with the body replaced by the
// given block fragments. Returns a Buffer ready to store or hand to Word.
export function buildDocx(shellDoc, blockXmls) {
  const body = blockXmls.join('') + shellDoc.sectPr;
  const xml = shellDoc.prefix + body + shellDoc.suffix;
  const zip = new AdmZip(shellDoc.zip.toBuffer());
  zip.updateFile('word/document.xml', Buffer.from(xml, 'utf8'));
  return zip.toBuffer();
}


// Wraps one run according to the revision it already sits inside. Text
// already marked as deleted is left alone. Text marked as an insertion that is
// now being deleted becomes a deletion nested inside the insertion, which is
// how Word records one author removing another author's unaccepted text.
function wrapRun(run, kind, enclosing, attrs) {
  if (enclosing === 'del') return run;
  if (kind === 'ins') return enclosing === 'ins' ? run : `<w:ins ${attrs()}>${run}</w:ins>`;
  const body = run.replace(/<w:t(\s[^>]*)?>/g, (m, at) => `<w:delText${at || ''}>`)
                  .replace(/<\/w:t>/g, '</w:delText>');
  return `<w:del ${attrs()}>${body}</w:del>`;
}

// Walks a block tracking which revision element each run sits inside, and
// wraps each run accordingly. A plain regex replace cannot know whether a run
// is already inside another author's insertion.
function trackRuns(blockXml, kind, attrs) {
  const token = /<w:(ins|del)\b[^>]*?(\/?)>|<\/w:(ins|del)>|<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g;
  const stack = [];
  let out = '', last = 0, m;
  while ((m = token.exec(blockXml)) !== null) {
    out += blockXml.slice(last, m.index);
    last = m.index + m[0].length;
    if (m[1]) {
      // A self closing revision element is a paragraph mark flag, not a
      // container, so it never opens a scope.
      if (!m[2]) stack.push(m[1]);
      out += m[0];
    } else if (m[3]) {
      stack.pop();
      out += m[0];
    } else {
      out += wrapRun(m[0], kind, stack[stack.length - 1], attrs);
    }
  }
  return out + blockXml.slice(last);
}

// Rewrites a block as a Word tracked change, so a merged file can be settled
// with the editor's own Accept and Reject commands. kind is 'del' or 'ins'.
// A block that already carries unaccepted revisions is handled rather than
// refused: existing revisions are kept and the new one is layered over them,
// so a document can be combined repeatedly without being settled in between.
export function wrapTracked(blockXml, kind, author, startId = 1000) {
  const date = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const a = encodeAttr(author || 'Docuherence');
  let id = startId;
  const attrs = () => `w:id="${id++}" w:author="${a}" w:date="${date}"`;

  let x = trackRuns(blockXml, kind, attrs);

  // The paragraph mark carries its own revision flag inside pPr's rPr, so
  // accepting or rejecting removes or keeps the paragraph break itself, not
  // only the text inside it. Within rPr the revision element comes first;
  // a fresh rPr goes last inside pPr, both per the schema's ordering.
  if (x.startsWith('<w:p')) {
    const flag = `<w:${kind} ${attrs()}/>`;
    // Same as above: a self closing properties element is opened up rather
    // than duplicated.
    x = x.replace(/<w:pPr\s*\/>/, '<w:pPr></w:pPr>');
    const pprEnd = x.indexOf('</w:pPr>');
    const ppr = pprEnd === -1 ? '' : x.slice(0, pprEnd);
    // A paragraph mark that already carries a revision keeps it. A second flag
    // on the same mark is invalid markup.
    if (/<w:(?:ins|del)\b/.test(ppr)) {
      return x;
    }
    if (ppr.includes('<w:rPr>')) {
      x = x.replace('<w:rPr>', `<w:rPr>${flag}`);
    } else if (pprEnd !== -1) {
      x = x.slice(0, pprEnd) + `<w:rPr>${flag}</w:rPr>` + x.slice(pprEnd);
    } else {
      const openEnd = x.indexOf('>') + 1;
      if (x[openEnd - 2] !== '/') {
        x = x.slice(0, openEnd) + `<w:pPr><w:rPr>${flag}</w:rPr></w:pPr>` + x.slice(openEnd);
      }
    }
  }
  return x;
}

// ---- Word level conflicts ---------------------------------------------------
// When two versions of a paragraph differ, rebuild it once with only the
// differing words marked, rather than striking out the whole paragraph and
// inserting it again in full. This matches how Word marks the same change.

// Run content that is not plain text: pictures, fields, breaks, tabs, and
// references into other parts. These cannot be split at a character offset,
// so paragraphs containing them are marked as whole blocks instead.
const NOT_PLAIN_TEXT = /<w:(?:drawing|pict|object|fldChar|instrText|br|tab|sym|footnoteReference|endnoteReference|commentReference|commentRangeStart|commentRangeEnd)\b/;

// Splits a paragraph into its runs, each with the formatting it carries and
// the text it holds. Returns null when the paragraph holds anything that
// cannot be sliced.
export function paragraphRuns(paragraphXml) {
  const bodyStart = paragraphXml.indexOf('</w:pPr>');
  const body = bodyStart === -1
    ? paragraphXml.slice(paragraphXml.indexOf('>') + 1)
    : paragraphXml.slice(bodyStart + '</w:pPr>'.length);
  if (NOT_PLAIN_TEXT.test(body)) return null;
  const runs = [];
  const re = /<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g;
  let m;
  let covered = 0;
  while ((m = re.exec(body)) !== null) {
    covered += m[0].length;
    const inner = m[1];
    const rPr = /^<w:rPr>[\s\S]*?<\/w:rPr>/.exec(inner)?.[0] || '';
    const text = [...inner.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)]
      .map(x => decodeEntities(x[1])).join('');
    runs.push({ rPr, text });
  }
  // Rebuilding keeps only the runs, so anything between them (a bookmark, an
  // existing revision) would be lost. Only paragraphs made entirely of runs
  // are rebuilt.
  if (covered !== body.replace(/<\/w:p>$/, '').length) return null;
  return runs;
}

// Returns the text between two character offsets as runs, each keeping the
// formatting of the run it came from, so bold and italic survive the rebuild.
function slice(runs, start, end) {
  const out = [];
  let at = 0;
  for (const r of runs) {
    const from = at, to = at + r.text.length;
    at = to;
    if (to <= start || from >= end) continue;
    const text = r.text.slice(Math.max(0, start - from), Math.min(r.text.length, end - from));
    if (text) out.push({ rPr: r.rPr, text });
  }
  return out;
}

function runXml(pieces, tag) {
  return pieces.map(p =>
    `<w:r>${p.rPr}<w:${tag} xml:space="preserve">${encodeEntities(p.text)}</w:${tag}></w:r>`).join('');
}

// Rebuilds a paragraph with both readings and only the differing words
// marked, keeping this side's paragraph properties. Returns null if either
// paragraph cannot be split; the caller then marks whole blocks.
export function wordLevelConflict(oursXml, theirsXml, oursAuthor, theirsAuthor, startId = 1000) {
  const ours = paragraphRuns(oursXml);
  const theirs = paragraphRuns(theirsXml);
  if (!ours || !theirs) return null;

  // Diff the exact characters that will be sliced. blockText collapses
  // whitespace, so offsets taken from it would drift after any double space.
  const oursText = ours.map(r => r.text).join('');
  const theirsText = theirs.map(r => r.text).join('');
  const segments = wordDiff(oursText, theirsText);

  const date = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  let id = startId;
  const attrs = (who) =>
    `w:id="${id++}" w:author="${encodeAttr(who || 'Docuherence')}" w:date="${date}"`;

  let o = 0, t = 0, out = '';
  for (const seg of segments) {
    if (seg.op === 'eq') {
      out += runXml(slice(ours, o, o + seg.text.length), 't');
      o += seg.text.length;
      t += seg.text.length;
    } else if (seg.op === 'del') {
      // Words only this side has read as a deletion proposed by this side.
      out += `<w:del ${attrs(oursAuthor)}>`
        + runXml(slice(ours, o, o + seg.text.length), 'delText') + '</w:del>';
      o += seg.text.length;
    } else {
      // Words only the other side has arrive as their insertion, carrying
      // their own formatting rather than borrowing this side's.
      out += `<w:ins ${attrs(theirsAuthor)}>`
        + runXml(slice(theirs, t, t + seg.text.length), 't') + '</w:ins>';
      t += seg.text.length;
    }
  }

  const pprEnd = oursXml.indexOf('</w:pPr>');
  const head = pprEnd === -1
    ? oursXml.slice(0, oursXml.indexOf('>') + 1)
    : oursXml.slice(0, pprEnd + '</w:pPr>'.length);
  // The paragraph itself is neither added nor removed here, so its mark
  // carries no revision flag. Only the words inside it are in question.
  return head + out + '</w:p>';
}

// ---- Comments on otherwise unchanged paragraphs -----------------------------
// A comment added to a paragraph whose text did not change still has to
// survive a merge. It must not be treated as a disagreement, so a commented
// paragraph is never split into two readings. These helpers carry comments
// onto a paragraph the merge is otherwise keeping as it is.

const COMMENT_MARKERS = /<w:commentRangeStart\s+w:id="(-?\d+)"\s*\/>|<w:commentRangeEnd\s+w:id="(-?\d+)"\s*\/>|<w:commentReference\s+w:id="(-?\d+)"\s*\/>/g;

// Every comment a block refers to, in the order it refers to them.
export function commentIdsIn(blockXml) {
  const ids = [];
  for (const m of blockXml.matchAll(COMMENT_MARKERS)) {
    const id = m[1] ?? m[2] ?? m[3];
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

// Returns the block with the given comment ids removed, or with every comment
// removed when ids is null.
export function withoutComments(blockXml, ids = null) {
  return blockXml.replace(COMMENT_MARKERS, (whole, a, b, c) => {
    const id = a ?? b ?? c;
    return ids === null || ids.includes(id) ? '' : whole;
  });
}

// Returns the character range each comment covers within the paragraph's
// text, keyed by comment id.
export function commentSpans(paragraphXml) {
  const spans = new Map();
  const token = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:commentRange(Start|End)\s+w:id="(-?\d+)"\s*\/>/g;
  let at = 0, m;
  while ((m = token.exec(paragraphXml)) !== null) {
    if (m[1] !== undefined) { at += decodeEntities(m[1]).length; continue; }
    const span = spans.get(m[3]) || {};
    if (m[2] === 'Start') span.start = at; else span.end = at;
    spans.set(m[3], span);
  }
  return spans;
}

// Rewrites a paragraph's runs with markup inserted at given character
// offsets, splitting a run where an offset falls inside it. Each piece keeps
// the formatting of the run it came from.
function emitWithMarkers(runs, marks) {
  const offsets = [...marks.keys()].sort((a, b) => a - b);
  let out = '', at = 0, next = 0;
  for (const r of runs) {
    let pos = 0;
    while (next < offsets.length && offsets[next] < at + r.text.length) {
      const cut = Math.max(pos, offsets[next] - at);
      if (cut > pos) out += runXml([{ rPr: r.rPr, text: r.text.slice(pos, cut) }], 't');
      out += marks.get(offsets[next]);
      pos = cut;
      next++;
    }
    if (pos < r.text.length) out += runXml([{ rPr: r.rPr, text: r.text.slice(pos) }], 't');
    at += r.text.length;
  }
  while (next < offsets.length) out += marks.get(offsets[next++]);
  return out;
}

// Copies the comments from theirsXml onto oursXml, another version of the same
// paragraph. Each comment is anchored to the same words it covered in
// theirsXml when those words appear exactly once in oursXml. Otherwise it is
// anchored to the whole paragraph, since guessing at the words could attach
// it to the wrong ones.
export function graftComments(oursXml, theirsXml) {
  const mine = commentIdsIn(oursXml);
  const ids = commentIdsIn(theirsXml).filter(id => !mine.includes(id));
  if (!ids.length || !oursXml.startsWith('<w:p')) return oursXml;

  const pprEnd = oursXml.indexOf('</w:pPr>');
  const bodyStart = pprEnd === -1 ? oursXml.indexOf('>') + 1 : pprEnd + '</w:pPr>'.length;
  const bodyEnd = oursXml.lastIndexOf('</w:p>');
  if (bodyEnd < bodyStart) return oursXml;

  const opens = (list) => list.map(id => `<w:commentRangeStart w:id="${id}"/>`).join('');
  const closes = (list) => list.map(id =>
    `<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`).join('');
  const wholeParagraph = () =>
    oursXml.slice(0, bodyStart) + opens(ids) + oursXml.slice(bodyStart, bodyEnd)
    + closes(ids) + oursXml.slice(bodyEnd);

  // Placing a marker inside ours requires rebuilding its runs. Paragraphs that
  // cannot be rebuilt (pictures, fields, existing comments) get whole
  // paragraph anchoring.
  const runs = paragraphRuns(oursXml);
  if (!runs) return wholeParagraph();

  const oursText = runs.map(r => r.text).join('');
  const theirsSpans = commentSpans(theirsXml);
  const theirsRuns = paragraphRuns(withoutComments(theirsXml));
  if (!theirsRuns) return wholeParagraph();
  const theirsText = theirsRuns.map(r => r.text).join('');

  const marks = new Map();
  const add = (at, xml) => marks.set(at, (marks.get(at) || '') + xml);
  const unplaced = [];
  for (const id of ids) {
    const span = theirsSpans.get(id);
    const words = span && span.start < span.end
      ? theirsText.slice(span.start, span.end) : '';
    const first = words ? oursText.indexOf(words) : -1;
    // Several matches and no way to choose is the same as no match: the
    // comment goes on the paragraph rather than on a guess.
    if (first === -1 || first !== oursText.lastIndexOf(words)) { unplaced.push(id); continue; }
    add(first, opens([id]));
    add(first + words.length, closes([id]));
  }
  if (unplaced.length === ids.length) return wholeParagraph();
  if (unplaced.length) {
    add(0, opens(unplaced));
    add(oursText.length, closes(unplaced));
  }
  return oursXml.slice(0, bodyStart) + emitWithMarkers(runs, marks) + oursXml.slice(bodyEnd);
}

// A paragraph flagged as a merge conflict gets light shading and a label so
// it stands out in Word without depending on any custom style definitions.
export function conflictParagraph(label, fill) {
  const t = encodeEntities(label);
  return `<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/></w:pPr>` +
         `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
}

// Elements that must come before w:shd inside w:pPr. The schema fixes the
// order of paragraph properties, and a reader that finds them out of order
// treats the file as damaged and offers to repair it.
const BEFORE_SHD = [
  'w:pStyle', 'w:keepNext', 'w:keepLines', 'w:pageBreakBefore', 'w:framePr',
  'w:widowControl', 'w:numPr', 'w:suppressLineNumbers', 'w:pBdr',
];

// Returns the offset inside a properties element where w:shd belongs: after
// the last element that outranks it, or at the very start when none is there.
function shdInsertionPoint(ppr) {
  let at = 0;
  for (const tag of BEFORE_SHD) {
    const re = new RegExp(`<${tag}\\b[^>]*?(?:/>|>[\\s\\S]*?</${tag}>)`, 'g');
    let m, last = null;
    while ((m = re.exec(ppr))) last = m;
    if (last) at = Math.max(at, last.index + last[0].length);
  }
  return at;
}

// Applies background shading to a paragraph, placing w:shd where the schema
// requires it within the paragraph properties.
export function shadeBlock(blockXml, fill) {
  if (!blockXml.startsWith('<w:p')) return blockXml;
  const shd = `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`;
  const open = blockXml.indexOf('<w:pPr>');
  if (open !== -1) {
    const close = blockXml.indexOf('</w:pPr>', open);
    const inner = blockXml.slice(open + 7, close);
    // A paragraph that already carries shading keeps one element, recolored,
    // rather than gaining a second one that contradicts the first.
    if (/<w:shd\b/.test(inner)) {
      return blockXml.slice(0, open + 7)
        + inner.replace(/<w:shd\b[^>]*?\/>/, shd)
        + blockXml.slice(close);
    }
    const at = shdInsertionPoint(inner);
    return blockXml.slice(0, open + 7) + inner.slice(0, at) + shd + inner.slice(at)
      + blockXml.slice(close);
  }
  // Word and LibreOffice write <w:pPr/> for a paragraph with no properties.
  // Open it up rather than adding a second w:pPr, which would be invalid.
  if (/<w:pPr\s*\/>/.test(blockXml)) {
    return blockXml.replace(/<w:pPr\s*\/>/, `<w:pPr>${shd}</w:pPr>`);
  }
  const openEnd = blockXml.indexOf('>') + 1;
  if (blockXml[openEnd - 2] === '/') return blockXml;
  return blockXml.slice(0, openEnd) + `<w:pPr>${shd}</w:pPr>` + blockXml.slice(openEnd);
}

// The package for a newly created document. It includes what Word itself
// writes: document and extended properties, a style part, the usual namespace
// declarations, and a section with a real page size. LibreOffice rejects a
// package with less than this as corrupt.

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const OFFICE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

// Namespace declarations for w:document. Pictures and other content added
// later need the r:, wp: and mc: prefixes to be declared.
const DOC_NS = [
  `xmlns:w="${W_NS}"`,
  `xmlns:r="${OFFICE_REL}"`,
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
  // The xml prefix is predefined and must not be declared; some readers
  // reject a document that does.
].join(' ');

// US Letter with one inch margins, in twentieths of a point. Without an
// explicit page size each reader picks its own, and the document paginates
// differently depending on where it is opened.
const SECT_PR =
  '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/>' +
  '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" ' +
  'w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>';

const MINIMAL_PARTS = {
  '[Content_Types].xml':
    DECL +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Default Extension="png" ContentType="image/png"/>' +
    '<Default Extension="jpeg" ContentType="image/jpeg"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
    '</Types>',
  '_rels/.rels':
    DECL +
    `<Relationships xmlns="${PKG_REL}">` +
    `<Relationship Id="rId1" Type="${OFFICE_REL}/officeDocument" Target="word/document.xml"/>` +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    `<Relationship Id="rId3" Type="${OFFICE_REL}/extended-properties" Target="docProps/app.xml"/>` +
    '</Relationships>',
  'word/_rels/document.xml.rels':
    DECL +
    `<Relationships xmlns="${PKG_REL}">` +
    `<Relationship Id="rId1" Type="${OFFICE_REL}/styles" Target="styles.xml"/>` +
    '</Relationships>',
  'docProps/core.xml':
    DECL +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    '<dc:title></dc:title><dc:creator>Docuherence</dc:creator>' +
    '<cp:lastModifiedBy>Docuherence</cp:lastModifiedBy></cp:coreProperties>',
  'docProps/app.xml':
    DECL +
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" ' +
    'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
    '<Application>Docuherence</Application></Properties>',
  // Enough of a style part for a reader to lay text out: the document
  // defaults, and the Normal style every paragraph falls back to.
  'word/styles.xml':
    DECL +
    `<w:styles xmlns:w="${W_NS}">` +
    '<w:docDefaults><w:rPrDefault><w:rPr>' +
    '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>' +
    '<w:sz w:val="22"/><w:szCs w:val="22"/>' +
    '</w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
    '</w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal">' +
    '<w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '</w:styles>',
};

// Builds a small valid docx from plain paragraph strings. Tests use this, and
// the app uses it when a brand new document is created inside Docuherence.
export function makeDocx(paragraphs) {
  const body = paragraphs.map(p =>
    `<w:p><w:r><w:t xml:space="preserve">${encodeEntities(p)}</w:t></w:r></w:p>`
  ).join('');
  const doc = DECL + `<w:document ${DOC_NS}><w:body>${body}${SECT_PR}</w:body></w:document>`;
  const zip = new AdmZip();
  for (const [name, content] of Object.entries(MINIMAL_PARTS)) {
    zip.addFile(name, Buffer.from(content, 'utf8'));
  }
  zip.addFile('word/document.xml', Buffer.from(doc, 'utf8'));
  return zip.toBuffer();
}
