// docx.js
// Reads and writes the parts of a .docx package that Docuherence cares about.
// A .docx file is a zip archive. The document body lives in word/document.xml
// as a flat sequence of block elements (w:p paragraphs, w:tbl tables, and a
// trailing w:sectPr). Docuherence treats each top level block as the unit of
// comparison and merging, which keeps formatting intact because blocks travel
// as raw XML fragments rather than reconstructed markup.

import AdmZip from 'adm-zip';
import crypto from 'node:crypto';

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

export function readDocx(buffer) {
  const zip = new AdmZip(buffer);
  const entry = zip.getEntry('word/document.xml');
  if (!entry) throw new Error('Not a Word document: word/document.xml is missing');
  const xml = zip.readAsText(entry);
  const bodyStart = xml.indexOf('<w:body');
  const bodyOpenEnd = xml.indexOf('>', bodyStart) + 1;
  const bodyClose = xml.lastIndexOf('</w:body>');
  const bodyXml = xml.slice(bodyOpenEnd, bodyClose);
  const all = splitBody(bodyXml);
  const hasher = makePartHasher(zip);
  const sectPr = all.find(b => tagNameAt(b, 1) === 'w:sectPr') || '';
  const blocks = all.filter(b => tagNameAt(b, 1) !== 'w:sectPr')
                    .map(x => { const text = blockText(x); return { xml: x, text, key: blockKey(x, text, hasher) }; });
  return { zip, prefix: xml.slice(0, bodyOpenEnd), suffix: xml.slice(bodyClose), sectPr, blocks };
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
// Reject buttons rather than through hand editing. Returns null when the
// block already carries tracked changes, since nesting revision marks is
// invalid; the caller then falls back to shaded conflict markers.
export function wrapTracked(blockXml, kind, author, startId = 1000) {
  if (/<w:(?:ins|del)[\s>]/.test(blockXml)) return null;
  const date = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const a = encodeEntities(author || 'Docuherence');
  let id = startId;
  const attrs = () => `w:id="${id++}" w:author="${a}" w:date="${date}"`;

  // Each run is wrapped whole. Deleted text must live in w:delText rather
  // than w:t, or Word treats the strikethrough content as still present.
  let x = blockXml.replace(/<w:r(\s[^>]*)?>[\s\S]*?<\/w:r>/g, (run) => {
    let body = run;
    if (kind === 'del') {
      body = body.replace(/<w:t(\s[^>]*)?>/g, (m, at) => `<w:delText${at || ''}>`)
                 .replace(/<\/w:t>/g, '</w:delText>');
    }
    return `<w:${kind} ${attrs()}>${body}</w:${kind}>`;
  });

  // The paragraph mark carries its own revision flag inside pPr's rPr, so
  // accepting or rejecting removes or keeps the paragraph break itself, not
  // only the text inside it. Within rPr the revision element comes first;
  // a fresh rPr goes last inside pPr, both per the schema's ordering.
  if (x.startsWith('<w:p')) {
    const flag = `<w:${kind} ${attrs()}/>`;
    const pprEnd = x.indexOf('</w:pPr>');
    const ppr = pprEnd === -1 ? '' : x.slice(0, pprEnd);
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

// A paragraph flagged as a merge conflict gets light shading and a label so
// it stands out in Word without depending on any custom style definitions.
export function conflictParagraph(label, fill) {
  const t = encodeEntities(label);
  return `<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/></w:pPr>` +
         `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
}

// Applies shading to an existing paragraph so conflicting content is visibly
// grouped with its marker lines when the merged file opens in Word.
export function shadeBlock(blockXml, fill) {
  if (!blockXml.startsWith('<w:p')) return blockXml;
  const shd = `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`;
  if (blockXml.includes('<w:pPr>')) {
    return blockXml.replace('<w:pPr>', `<w:pPr>${shd}`);
  }
  const openEnd = blockXml.indexOf('>') + 1;
  if (blockXml[openEnd - 2] === '/') return blockXml;
  return blockXml.slice(0, openEnd) + `<w:pPr>${shd}</w:pPr>` + blockXml.slice(openEnd);
}

const MINIMAL_PARTS = {
  '[Content_Types].xml':
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '</Types>',
  '_rels/.rels':
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>',
  'word/_rels/document.xml.rels':
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>',
};

// Builds a small valid docx from plain paragraph strings. Tests use this, and
// the app uses it when a brand new document is created inside Docuherence.
export function makeDocx(paragraphs) {
  const body = paragraphs.map(p =>
    `<w:p><w:r><w:t xml:space="preserve">${encodeEntities(p)}</w:t></w:r></w:p>`
  ).join('');
  const doc =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${body}<w:sectPr/></w:body></w:document>`;
  const zip = new AdmZip();
  for (const [name, content] of Object.entries(MINIMAL_PARTS)) {
    zip.addFile(name, Buffer.from(content, 'utf8'));
  }
  zip.addFile('word/document.xml', Buffer.from(doc, 'utf8'));
  return zip.toBuffer();
}
