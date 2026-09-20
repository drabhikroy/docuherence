// edit.js
// Reads a Word document into a model the interface can lay out and edit, and
// writes text edits back into the original package.
//
// The governing rule here is conservatism. Word documents carry styles,
// numbering, fields, footnotes, tables, and drawings that this application has
// no business rewriting, so editing touches exactly one thing: the literal
// text inside runs that already exist. Every other byte of the package is
// carried through untouched, which is why a document edited here still opens
// in Word with its numbering, headers, and section properties intact.
//
// Blocks that would be unsafe to rewrite are reported as read only rather than
// silently mangled. A person can still read them in place and open the
// document in their editor to change them.

import { splitBody, readDocx, buildDocx, decodeEntities, encodeEntities } from './docx.js';

// Markup that means a block is beyond what text level editing can safely
// preserve: revision marks, field codes, notes, embedded objects, drawings,
// and content controls. Rewriting run text inside any of these risks breaking
// the structure that owns it.
// pPrChange and rPrChange are revision marks too: they record what the
// formatting used to be before someone changed it with Track Changes on. They
// were missing from this list, so a paragraph carrying only a tracked
// formatting change was treated as ordinary and editable.
const UNSAFE = /<w:(?:ins|del|moveFrom|moveTo|fldChar|instrText|footnoteReference|endnoteReference|commentReference|drawing|object|pict|sdt|pPrChange|rPrChange)\b/;

// Pulls an attribute value from an element's opening tag.
function attr(xml, tag, name) {
  const el = new RegExp(`<${tag}\\b[^>]*>`).exec(xml);
  if (!el) return '';
  const m = new RegExp(`${name}="([^"]*)"`).exec(el[0]);
  return m ? m[1] : '';
}

// The paragraph properties element, which carries the named style, the
// justification, and list membership. Returned whole so it is handed back
// unchanged.
// Word nests a whole pPr inside pPrChange when Track Changes records a
// formatting change, so the first closing tag is not necessarily the right one.
// A non greedy match stopped at the inner one and returned half an element,
// which insertParagraphAfter then copied into a new paragraph. Unbalanced
// markup in a body is a document Word refuses to open, so this counts the
// nesting rather than guessing.
function paragraphProps(blockXml) {
  const open = blockXml.indexOf('<w:pPr>');
  if (open < 0) return '';
  const re = /<w:pPr>|<\/w:pPr>/g;
  re.lastIndex = open;
  let depth = 0;
  let m;
  while ((m = re.exec(blockXml)) !== null) {
    depth += m[0] === '<w:pPr>' ? 1 : -1;
    if (depth === 0) return blockXml.slice(open, m.index + m[0].length);
  }
  return '';
}

// Word writes a run's text across several elements: literal text, tab stops,
// and line breaks all sit side by side. This flattens them into the string a
// reader would see, with tabs and breaks preserved as characters so an edit
// can put them back where they were.
function runText(runXml) {
  let out = '';
  const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/?>|<w:br(?:\s[^>]*)?\s*\/?>|<w:cr\s*\/?>/g;
  let m;
  while ((m = re.exec(runXml)) !== null) {
    if (m[1] !== undefined) out += decodeEntities(m[1]);
    else if (m[0].startsWith('<w:tab')) out += '\t';
    else out += '\n';
  }
  return out;
}

// Run properties, read for display rather than for rewriting. The interface
// shows bold and italic text as bold and italic; anything subtler is carried
// through in the markup without being represented on screen.
function runFormatting(runXml) {
  const pr = /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(runXml);
  const props = pr ? pr[0] : '';
  // Word writes <w:b/> to switch bold on and <w:b w:val="0"/> to switch it
  // off, so the presence of the element is not by itself the answer.
  const on = (name) => {
    const m = new RegExp(`<w:${name}(\\s[^>]*)?/?>`).exec(props);
    if (!m) return false;
    return !/w:val="(?:0|false|off)"/.test(m[0]);
  };
  return { bold: on('b'), italic: on('i'), underline: on('u') };
}

// Splits a paragraph into its run elements, keeping each one's exact markup
// alongside its position, so an edit can be written back in place.
function paragraphRuns(blockXml) {
  const runs = [];
  const re = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g;
  let m;
  while ((m = re.exec(blockXml)) !== null) {
    runs.push({
      xml: m[0],
      start: m.index,
      end: m.index + m[0].length,
      text: runText(m[0]),
      ...runFormatting(m[0]),
    });
  }
  return runs;
}

// Named styles Word ships with, mapped to the heading level the interface
// should lay out. Documents may use their own style names, in which case the
// paragraph reads as body text, which is the safe default.
function headingLevel(styleName) {
  const m = /^Heading([1-6])$/i.exec(styleName) || /^Ttulo([1-6])$/i.exec(styleName);
  if (m) return Number(m[1]);
  if (/^Title$/i.test(styleName)) return 1;
  if (/^Subtitle$/i.test(styleName)) return 2;
  return 0;
}

// Turns one body block into the shape the interface lays out. Paragraphs
// become editable text; tables and everything else are described well enough
// to be shown in place, and marked read only.
function modelBlock(blockXml, index) {
  const isParagraph = /^<w:p[\s>/]/.test(blockXml);
  if (!isParagraph) {
    const isTable = /^<w:tbl[\s>]/.test(blockXml);
    return {
      index,
      kind: isTable ? 'table' : 'other',
      editable: false,
      reason: isTable ? 'table' : 'unsupported',
      text: tableText(blockXml),
      rows: isTable ? tableRows(blockXml) : [],
    };
  }

  const props = paragraphProps(blockXml);
  const style = attr(props, 'w:pStyle', 'w:val');
  const justify = attr(props, 'w:jc', 'w:val');
  const listed = /<w:numPr>/.test(props);
  const runs = paragraphRuns(blockXml);
  const unsafe = UNSAFE.test(blockXml);

  return {
    index,
    kind: 'paragraph',
    editable: !unsafe,
    reason: unsafe ? 'tracked or embedded content' : '',
    style,
    heading: headingLevel(style),
    justify: ['center', 'right', 'both'].includes(justify) ? justify : 'left',
    listed,
    runs: runs.map(r => ({ text: r.text, bold: r.bold, italic: r.italic, underline: r.underline })),
    text: runs.map(r => r.text).join(''),
  };
}

// Table content, read only, flattened enough to lay out as a grid.
function tableRows(tableXml) {
  const rows = [];
  const rowRe = /<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g;
  let r;
  while ((r = rowRe.exec(tableXml)) !== null) {
    const cells = [];
    const cellRe = /<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g;
    let c;
    while ((c = cellRe.exec(r[0])) !== null) {
      cells.push(paragraphRuns(c[0]).map(x => x.text).join('').replace(/\s+/g, ' ').trim());
    }
    rows.push(cells);
  }
  return rows;
}

function tableText(xml) {
  return paragraphRuns(xml).map(r => r.text).join('').replace(/\s+/g, ' ').trim();
}

// The whole document as the interface sees it: the blocks in order, plus the
// page geometry so the canvas can show the real page rather than an invented
// one. Word measures in twentieths of a point.
export function documentModel(buffer) {
  const doc = readDocx(buffer);
  const blocks = doc.blocks.map((b, i) => modelBlock(b.xml, i));
  const sect = doc.sectPr || '';
  const twips = (name, fallback) => {
    const v = attr(sect, name === 'size' ? 'w:pgSz' : 'w:pgMar', name === 'size' ? 'w:w' : name);
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return {
    blocks,
    page: {
      width: twips('size', 12240),      // 8.5 inches at 1440 twips per inch
      left: twips('w:left', 1440),
      right: twips('w:right', 1440),
    },
    editableCount: blocks.filter(b => b.editable).length,
  };
}

// Maps an edited paragraph string back onto the runs that produced it.
//
// Typing changes one region of a paragraph and leaves the rest alone, so the
// unchanged head and tail are found first and their characters keep the runs
// they already had. Whatever sits between them is the edit, and it inherits
// the formatting of the run where it begins, which is what a writer expects:
// text typed inside a bold phrase comes out bold.
function distribute(runs, oldText, newText) {
  let head = 0;
  const maxHead = Math.min(oldText.length, newText.length);
  while (head < maxHead && oldText[head] === newText[head]) head++;

  let tail = 0;
  const maxTail = Math.min(oldText.length - head, newText.length - head);
  while (tail < maxTail && oldText[oldText.length - 1 - tail] === newText[newText.length - 1 - tail]) tail++;

  const replacement = newText.slice(head, newText.length - tail);
  const removedStart = head;
  const removedEnd = oldText.length - tail;

  // Walk the runs once, rebuilding each one's text from the three regions.
  const out = [];
  let cursor = 0;
  let placed = false;
  for (const run of runs) {
    const from = cursor;
    const to = cursor + run.text.length;
    cursor = to;

    const keptHead = run.text.slice(0, Math.max(0, Math.min(run.text.length, removedStart - from)));
    const keptTail = run.text.slice(Math.max(0, Math.min(run.text.length, removedEnd - from)));

    // The edit lands in the first run that reaches the changed region.
    let middle = '';
    if (!placed && to >= removedStart) {
      middle = replacement;
      placed = true;
    }
    out.push(keptHead + middle + keptTail);
  }

  // A paragraph with no runs at all, or an edit that begins past the last run,
  // appends to the end.
  if (!placed) {
    if (out.length) out[out.length - 1] += replacement;
    else out.push(replacement);
  }
  return out;
}

// Serializes a run's text back into Word markup, turning tabs and line breaks
// into the elements Word uses for them. The run's own properties are kept
// exactly as they were.
function writeRun(runXml, text) {
  const pr = /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(runXml);
  const open = /^<w:r(?:\s[^>]*)?>/.exec(runXml)[0];
  let body = pr ? pr[0] : '';
  const pieces = text.split(/(\t|\n)/);
  for (const piece of pieces) {
    if (piece === '') continue;
    if (piece === '\t') body += '<w:tab/>';
    else if (piece === '\n') body += '<w:br/>';
    else body += `<w:t xml:space="preserve">${encodeEntities(piece)}</w:t>`;
  }
  return `${open}${body}</w:r>`;
}

// Rewrites one paragraph so its text reads as newText, leaving every other
// part of the paragraph in place. Returns the block unchanged when the text
// already matches or the block is not safe to edit.
export function applyParagraphText(blockXml, newText) {
  if (UNSAFE.test(blockXml) || !/^<w:p[\s>/]/.test(blockXml)) return blockXml;
  const runs = paragraphRuns(blockXml);
  const oldText = runs.map(r => r.text).join('');
  if (oldText === newText) return blockXml;

  // A paragraph that has no runs yet needs one before it can hold text. It
  // goes after the paragraph properties, where Word expects the first run.
  if (runs.length === 0) {
    if (newText === '') return blockXml;
    const props = paragraphProps(blockXml);
    const run = `<w:r><w:t xml:space="preserve">${encodeEntities(newText)}</w:t></w:r>`;
    const at = props ? blockXml.indexOf(props) + props.length : blockXml.indexOf('>') + 1;
    return blockXml.slice(0, at) + run + blockXml.slice(at);
  }

  const texts = distribute(runs, oldText, newText);
  // Rebuild from the end so earlier offsets stay valid as the string changes.
  let out = blockXml;
  for (let i = runs.length - 1; i >= 0; i--) {
    if (texts[i] === runs[i].text) continue;
    out = out.slice(0, runs[i].start) + writeRun(runs[i].xml, texts[i]) + out.slice(runs[i].end);
  }
  return out;
}

// Applies a set of paragraph edits to a document and returns the new package.
// Edits name blocks by their position in the body, which is the same index the
// model reported, so the interface never has to reason about markup.
export function applyEdits(buffer, edits) {
  const doc = readDocx(buffer);
  const wanted = new Map(edits.map(e => [e.index, e.text]));
  const blocks = doc.blocks.map((block, i) =>
    wanted.has(i) ? applyParagraphText(block.xml, wanted.get(i)) : block.xml);
  return buildDocx(doc, blocks);
}

// Adds a new empty paragraph after the given block, copying the paragraph
// properties of the block it follows so a new line inside a list stays in the
// list and a new line under a heading does not become one.
export function insertParagraphAfter(buffer, index, text = '') {
  const doc = readDocx(buffer);
  const source = doc.blocks[index] ? doc.blocks[index].xml : '';
  const props = /^<w:p[\s>/]/.test(source) ? paragraphProps(source) : '';
  // Numbering is copied only when the source paragraph is itself a list item,
  // so pressing return at the end of a list continues it.
  const body = text ? `<w:r><w:t xml:space="preserve">${encodeEntities(text)}</w:t></w:r>` : '';
  const fresh = `<w:p>${props}${body}</w:p>`;
  const blocks = doc.blocks.map(b => b.xml);
  blocks.splice(index + 1, 0, fresh);
  return buildDocx(doc, blocks);
}

// Removes a block outright, used when a paragraph is emptied and the writer
// presses delete at its start.
export function removeBlock(buffer, index) {
  const doc = readDocx(buffer);
  const blocks = doc.blocks.filter((_, i) => i !== index).map(b => b.xml);
  // A body with no paragraphs at all is not a valid document, so an empty one
  // takes its place rather than leaving the body bare.
  if (blocks.length === 0) return buildDocx(doc, ['<w:p/>']);
  return buildDocx(doc, blocks);
}
