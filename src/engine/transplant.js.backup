// transplant.js
// Carries relationship backed content (images, hyperlinks, embedded objects)
// from a source package into a shell package during merge. Word never
// references binary content directly from paragraph XML; a drawing points at
// an rId, the rId points at a part such as word/media/image1.png, and the
// part's format is registered in [Content_Types].xml. Splicing a paragraph
// from another document therefore means carrying all three layers across:
// the part bytes, a fresh relationship entry, and a content type. Parts can
// reference further parts through rels files of their own (a chart part is
// the common case), so copying walks those references transitively.

import path from 'node:path';

const RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';

// Reads a rels part into a map of Id to { type, target, external }. A rels
// part that does not exist reads as empty, which is a valid state.
function parseRels(zip, relsName) {
  const entry = zip.getEntry(relsName);
  const rels = new Map();
  if (!entry) return rels;
  const xml = zip.readAsText(entry);
  const re = /<Relationship\b([^>]*)\/?>/g;
  let m;
  while ((m = re.exec(xml))) {
    const attrs = m[1];
    const id = /\bId="([^"]*)"/.exec(attrs)?.[1];
    const type = /\bType="([^"]*)"/.exec(attrs)?.[1];
    const target = /\bTarget="([^"]*)"/.exec(attrs)?.[1];
    const external = /\bTargetMode="External"/.test(attrs);
    if (id && type && target) rels.set(id, { type, target, external });
  }
  return rels;
}

function serializeRels(rels) {
  let out = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            `<Relationships xmlns="${RELS_NS}">`;
  for (const [id, r] of rels) {
    out += `<Relationship Id="${id}" Type="${r.type}" Target="${r.target}"` +
           (r.external ? ' TargetMode="External"' : '') + '/>';
  }
  return out + '</Relationships>';
}

// Content types: Default entries key on file extension, Override entries on
// full part name. Copied parts need one or the other present in the shell.
function parseContentTypes(zip) {
  const xml = zip.readAsText(zip.getEntry('[Content_Types].xml'));
  const defaults = new Map();
  const overrides = new Map();
  let m;
  const dre = /<Default Extension="([^"]*)" ContentType="([^"]*)"\/>/g;
  while ((m = dre.exec(xml))) defaults.set(m[1].toLowerCase(), m[2]);
  const ore = /<Override PartName="([^"]*)" ContentType="([^"]*)"\/>/g;
  while ((m = ore.exec(xml))) overrides.set(m[1], m[2]);
  return { defaults, overrides };
}

function serializeContentTypes(ct) {
  let out = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">';
  for (const [ext, type] of ct.defaults) out += `<Default Extension="${ext}" ContentType="${type}"/>`;
  for (const [part, type] of ct.overrides) out += `<Override PartName="${part}" ContentType="${type}"/>`;
  return out + '</Types>';
}

// Resolves a rels Target (which is relative to the part owning the rels
// file) into an absolute package part name without a leading slash.
function resolveTarget(baseDir, target) {
  const clean = target.startsWith('/') ? target.slice(1) : path.posix.join(baseDir, target);
  return path.posix.normalize(clean);
}

// The rels part for a given package part sits beside it in a _rels folder.
function relsNameFor(partName) {
  const dir = path.posix.dirname(partName);
  const base = path.posix.basename(partName);
  return path.posix.join(dir, '_rels', `${base}.rels`);
}

// Builds a transplanter bound to one shell package and one source package.
// remapBlock rewrites a block's relationship ids to shell ids, copying parts
// on demand; finalize writes the accumulated rels and content types back.
export function createTransplanter(shellZip, sourceZip) {
  const shellRels = parseRels(shellZip, 'word/_rels/document.xml.rels');
  const sourceRels = parseRels(sourceZip, 'word/_rels/document.xml.rels');
  const ct = parseContentTypes(shellZip);
  const sourceCt = parseContentTypes(sourceZip);

  // Fresh ids continue past everything the shell already uses, including
  // ids like rId7A that some producers emit; only the numeric tail counts.
  let nextId = 1;
  for (const id of shellRels.keys()) {
    const n = parseInt(/(\d+)/.exec(id)?.[1] || '0', 10);
    if (n >= nextId) nextId = n + 1;
  }
  const freshId = () => `rId${nextId++}`;

  const partMemo = new Map();   // source part name -> shell part name
  const idMemo = new Map();     // source rId -> shell rId
  let touched = false;

  // Registers the content type for a copied part, preferring the exact
  // Override the source declared, falling back to its extension Default.
  function carryContentType(sourceName, shellName) {
    const over = sourceCt.overrides.get('/' + sourceName);
    if (over) { ct.overrides.set('/' + shellName, over); return; }
    const ext = path.posix.extname(shellName).slice(1).toLowerCase();
    if (ext && !ct.defaults.has(ext)) {
      const type = sourceCt.defaults.get(ext) || guessType(ext);
      if (type) ct.defaults.set(ext, type);
    }
  }

  function guessType(ext) {
    const known = {
      png: 'image/png', jpeg: 'image/jpeg', jpg: 'image/jpeg', gif: 'image/gif',
      bmp: 'image/bmp', tiff: 'image/tiff', svg: 'image/svg+xml',
      emf: 'image/x-emf', wmf: 'image/x-wmf', bin: 'application/vnd.openxmlformats-officedocument.oleObject',
    };
    return known[ext] || null;
  }

  // Copies one part from source to shell, renaming on collision unless the
  // bytes already match, then walks the part's own rels so charts and other
  // compound content arrive whole. Returns the shell part name.
  function copyPart(sourceName, seen = new Set()) {
    if (partMemo.has(sourceName)) return partMemo.get(sourceName);
    if (seen.has(sourceName)) return sourceName;
    seen.add(sourceName);

    const entry = sourceZip.getEntry(sourceName);
    if (!entry) return null;
    const bytes = entry.getData();

    let shellName = sourceName;
    const existing = shellZip.getEntry(shellName);
    if (existing && !existing.getData().equals(bytes)) {
      const dir = path.posix.dirname(sourceName);
      const ext = path.posix.extname(sourceName);
      const stem = path.posix.basename(sourceName, ext);
      let i = 2;
      while (shellZip.getEntry(shellName)) {
        shellName = path.posix.join(dir, `${stem}-m${i}${ext}`);
        i++;
      }
    }
    partMemo.set(sourceName, shellName);

    if (!shellZip.getEntry(shellName)) {
      shellZip.addFile(shellName, bytes);
      carryContentType(sourceName, shellName);
      touched = true;
    }

    // Child rels travel with the part. Internal targets are copied first so
    // renamed parts can be pointed at correctly; external targets pass
    // through untouched.
    const childRelsName = relsNameFor(sourceName);
    const childRels = parseRels(sourceZip, childRelsName);
    if (childRels.size) {
      const dir = path.posix.dirname(sourceName);
      const rewritten = new Map();
      for (const [id, r] of childRels) {
        if (r.external) { rewritten.set(id, r); continue; }
        const abs = resolveTarget(dir, r.target);
        const copied = copyPart(abs, seen);
        if (!copied) continue;
        const rel = path.posix.relative(path.posix.dirname(shellName), copied);
        rewritten.set(id, { ...r, target: rel });
      }
      shellZip.addFile(relsNameFor(shellName), Buffer.from(serializeRels(rewritten), 'utf8'));
      touched = true;
    }
    return shellName;
  }

  // Maps one source document rId to a shell rId, copying whatever the
  // relationship points at. Returns null when the source id is unknown or
  // its target part is missing, so the caller can prune the reference.
  function remapId(id) {
    if (idMemo.has(id)) return idMemo.get(id);
    const rel = sourceRels.get(id);
    if (!rel) { idMemo.set(id, null); return null; }
    let mapped;
    if (rel.external) {
      mapped = freshId();
      shellRels.set(mapped, rel);
    } else {
      const abs = resolveTarget('word', rel.target);
      const copied = copyPart(abs);
      if (!copied) { idMemo.set(id, null); return null; }
      mapped = freshId();
      shellRels.set(mapped, { ...rel, target: path.posix.relative('word', copied) });
    }
    touched = true;
    idMemo.set(id, mapped);
    return mapped;
  }

  // Rewrites every relationship reference in a block. Attributes in the r
  // namespace (r:id, r:embed, r:link and friends) all name relationships.
  // References that cannot be carried are pruned: drawings, pictures, and
  // objects holding a dead id are removed whole; a hyperlink with a dead id
  // is unwrapped so its text survives.
  function remapBlock(blockXml) {
    let dead = false;
    let x = blockXml.replace(/\b(r:[A-Za-z]+)="([^"]+)"/g, (whole, attr, id) => {
      const mapped = remapId(id);
      if (mapped === null) { dead = true; return whole; }
      return `${attr}="${mapped}"`;
    });
    if (dead) {
      for (const container of ['w:drawing', 'w:pict', 'w:object']) {
        const re = new RegExp(`<${container}[\\s\\S]*?</${container}>`, 'g');
        x = x.replace(re, (frag) => hasDeadId(frag) ? '' : frag);
      }
      x = x.replace(/<w:hyperlink((?:\s[^>]*)?)>([\s\S]*?)<\/w:hyperlink>/g,
        (whole, attrs, inner) => hasDeadId(attrs) ? inner : whole);
    }
    return x;
  }

  // A reference is dead when its id resolved to null: unknown in the source
  // package or pointing at a part that does not exist.
  function hasDeadId(fragment) {
    const re = /\br:[A-Za-z]+="([^"]+)"/g;
    let m;
    while ((m = re.exec(fragment))) {
      if (idMemo.has(m[1]) && idMemo.get(m[1]) === null) return true;
    }
    return false;
  }

  // Writes the accumulated relationship and content type state into the
  // shell zip. A no op when nothing was carried across.
  function finalize() {
    if (!touched) return;
    const relsBuf = Buffer.from(serializeRels(shellRels), 'utf8');
    if (shellZip.getEntry('word/_rels/document.xml.rels')) {
      shellZip.updateFile('word/_rels/document.xml.rels', relsBuf);
    } else {
      shellZip.addFile('word/_rels/document.xml.rels', relsBuf);
    }
    shellZip.updateFile('[Content_Types].xml', Buffer.from(serializeContentTypes(ct), 'utf8'));
  }

  return { remapBlock, finalize };
}
