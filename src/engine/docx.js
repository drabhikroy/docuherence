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
  const blocks = [];
  let i = 0;
  const n = bodyXml.length;
  while (i < n) {
    const lt = bodyXml.indexOf('<', i);
    if (lt === -1) break;
    if (bodyXml[lt + 1] === '!' || bodyXml[lt + 1] === '?') {
      i = bodyXml.indexOf('>', lt) + 1;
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
  return blocks.filter(b => BLOCK_TAGS.has(tagNameAt(b, 1)));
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

// For a value going inside quotation marks rather than between tags. An author
// called John "Jack" Smith ended the attribute early and produced a document
// Word refuses to open, and the author name comes straight from Settings.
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

// What each comment in the package actually says, by the number the body
// points at it with. A paragraph carries only that number; without this, a
// comparison can say a comment arrived and not a word of what it asks.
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
  // A file caught halfway through a save has the part but not the body, and
  // the arithmetic below quietly produced nonsense rather than refusing. This
  // function is what stands between a half written file and the history, so it
  // has to say no.
  if (bodyStart === -1 || bodyClose === -1 || bodyClose < bodyStart) {
    throw new Error('Not a readable Word document: the body is missing or incomplete');
  }
  const bodyOpenEnd = xml.indexOf('>', bodyStart) + 1;
  const bodyXml = xml.slice(bodyOpenEnd, bodyClose);
  const all = splitBody(bodyXml);
  const hasher = makePartHasher(zip);
  const sectPr = all.find(b => tagNameAt(b, 1) === 'w:sectPr') || '';
  const blocks = all.filter(b => tagNameAt(b, 1) !== 'w:sectPr')
                    .map(x => { const text = blockText(x); return { xml: x, text, key: blockKey(x, text, hasher) }; });
  return { zip, prefix: xml.slice(0, bodyOpenEnd), suffix: xml.slice(bodyClose), sectPr, blocks,
           comments: readComments(zip) };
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


// Rewrites a block as a native Word tracked change, the same markup Word
// writes when Track Changes is on. Ours side conflicts become deletions and
// theirs side conflicts become insertions, each attributed to the author of
// the branch, so the merged file resolves through Word's own Accept and
// Reject buttons rather than through hand editing. A block that already
// carries somebody's unaccepted changes is handled rather than refused: the
// existing revisions are left standing and the new one is layered against
// them, which is how a document stays workable across several rounds of
// combining without anyone having to settle in between.
// Wraps one run, given the revision it is already sitting inside. Text a
// previous round already marked as deleted stays deleted and is left alone.
// Text already marked as an insertion, being deleted now, becomes an
// insertion that was then deleted, which is exactly what Word writes when
// one author deletes another author's unaccepted insertion.
function wrapRun(run, kind, enclosing, attrs) {
  if (enclosing === 'del') return run;
  if (kind === 'ins') return enclosing === 'ins' ? run : `<w:ins ${attrs()}>${run}</w:ins>`;
  const body = run.replace(/<w:t(\s[^>]*)?>/g, (m, at) => `<w:delText${at || ''}>`)
                  .replace(/<\/w:t>/g, '</w:delText>');
  return `<w:del ${attrs()}>${body}</w:del>`;
}

// Walks a block, tracking which revision element each run sits inside, and
// wraps the runs accordingly. A flat replace cannot do this: it has no idea
// whether the run it is looking at is already somebody else's insertion.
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
    // A paragraph mark that already carries a revision from an earlier round
    // keeps the one it has. Two flags on one mark is not a stronger claim,
    // it is markup no reader will accept.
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
// A disagreement inside a paragraph used to strike out the whole paragraph
// and reinsert the whole paragraph with one phrase different. Both copies of
// several hundred words sat there, near identical, and the reader had to find
// the difference by eye. That is not a record of a disagreement, it is a
// puzzle. What follows rebuilds the paragraph once, with only the words that
// actually differ marked, which is what Word writes for the same situation.

// Anything in a run that is not plain text: a picture, a field, a break, a
// tab, a reference into another part. Text can be cut at a character offset
// and these cannot, so a paragraph holding any of them is left to the
// whole-block path rather than quietly mangled.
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
  // Markup between the runs, such as a bookmark or a revision element from an
  // earlier round, would be dropped by a rebuild. Only a paragraph that is
  // nothing but its runs can be rebuilt safely.
  if (covered !== body.replace(/<\/w:p>$/, '').length) return null;
  return runs;
}

// The stretch of text between two character offsets, as runs, each keeping
// the formatting of the run it came from. This is what lets a bold phrase
// inside a conflicted paragraph stay bold.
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

// Rebuilds one paragraph holding both readings, with only the differing words
// marked. Keeps this side's paragraph properties, so the paragraph's own
// style and spacing survive. Returns null when either side cannot be sliced,
// and the caller then falls back to marking whole blocks.
export function wordLevelConflict(oursXml, theirsXml, oursAuthor, theirsAuthor, startId = 1000) {
  const ours = paragraphRuns(oursXml);
  const theirs = paragraphRuns(theirsXml);
  if (!ours || !theirs) return null;

  // The comparison has to run over the very characters the slicing will cut,
  // not over the tidied text used for diffing whole blocks. That text has its
  // runs of whitespace collapsed, so every offset after the first double
  // space would land in the wrong place and words would be cut in half.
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
// A comment is content. Somebody who reads a paragraph, leaves a note on it
// and changes not one word has still contributed something, and a merge that
// drops it has lost work. But a comment is also not a disagreement: two
// people commenting on the same untouched paragraph are not competing
// readings of it, so a comment must never turn one paragraph into two.
// These three helpers let a merge carry a note onto a paragraph it is
// otherwise taking unchanged.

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

// The same block with the named comments removed, or with all of them
// removed when no list is given. Used both to compare two readings of a
// paragraph ignoring their notes, and to drop notes already present on the
// other side before anything is carried across.
export function withoutComments(blockXml, ids = null) {
  return blockXml.replace(COMMENT_MARKERS, (whole, a, b, c) => {
    const id = a ?? b ?? c;
    return ids === null || ids.includes(id) ? '' : whole;
  });
}

// Puts the comments a block carries onto another reading of the same
// paragraph, anchored to the paragraph as a whole. The precise span the
// commenter highlighted cannot be recovered here, because the two readings
// may lay their runs out differently; the note lands on the right paragraph,
// which is what the reader needs, rather than on the wrong words.
// Where each comment sits in a paragraph, as a range over that paragraph's
// own text. The commenter chose those words, and the range is the only record
// of which ones they were.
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

// Rewrites a paragraph's runs with marker text inserted at given character
// offsets, splitting a run where an offset falls inside it. Formatting is
// carried on each piece, so cutting a run in half to open a comment there
// does not cost the words their bold or their italic.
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

// Puts the comments a block carries onto another reading of the same
// paragraph.
//
// The commenter highlighted particular words, and those words are worth
// keeping. So the span is read out of their reading as a range of text, and
// that text is looked for in ours. Found once, the comment lands on the same
// words it was written about. Found nowhere, or found several times with no
// way to tell which was meant, it lands on the paragraph instead, because a
// note on the right paragraph is useful and a note on the wrong words is
// worse than useless.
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

  // Ours has to be rebuildable for a marker to be placed inside it. A
  // paragraph holding a picture, a field, or comments of its own is left to
  // the paragraph wide anchoring below.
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

// Applies shading to an existing paragraph so conflicting content is visibly
// grouped with its marker lines when the merged file opens in Word.
// Everything that must precede w:shd inside w:pPr, in the order the schema
// fixes. Paragraph properties are a sequence rather than a set: shading placed
// ahead of w:pStyle is the kind of thing a reader repairs a document over, and
// a repaired document is rebuilt by the reader rather than read as written.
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
  // Word and LibreOffice both write <w:pPr/> for a paragraph with no
  // properties. Adding a second properties element beside it is markup no
  // reader will accept, so the empty one is opened up instead.
  if (/<w:pPr\s*\/>/.test(blockXml)) {
    return blockXml.replace(/<w:pPr\s*\/>/, `<w:pPr>${shd}</w:pPr>`);
  }
  const openEnd = blockXml.indexOf('>') + 1;
  if (blockXml[openEnd - 2] === '/') return blockXml;
  return blockXml.slice(0, openEnd) + `<w:pPr>${shd}</w:pPr>` + blockXml.slice(openEnd);
}

// A document this application creates has to look like a document Word would
// have created. The package below was once four parts with a single namespace
// declared, which is legal on paper and which LibreOffice refuses outright as
// a corrupt file. Readers expect the conventional furniture: the properties,
// the style part, the namespace declarations, and a section with a real page
// size on it. A file nobody can open is not a small file, it is a lost one.

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const OFFICE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

// Declared on w:document because a reader resolves every prefix it meets
// against this list, and a document carrying only w: has nowhere to put the
// relationship and markup compatibility attributes it will grow later.
const DOC_NS = [
  `xmlns:w="${W_NS}"`,
  `xmlns:r="${OFFICE_REL}"`,
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
  // The xml prefix is bound by the language itself and is deliberately not
  // listed. Redeclaring it is pointless at best and is rejected outright by
  // some readers, which would have traded one unopenable file for another.
].join(' ');

// US Letter with one inch margins, in twentieths of a point. A section with
// no page size leaves the reader to invent one, and two readers invent
// differently, so the same document repaginates as it travels.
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
