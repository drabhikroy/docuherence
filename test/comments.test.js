// comments.test.js
// Comments are the one kind of content that both has to survive a merge and
// must never cause one. Somebody who reads a paragraph and leaves a note on
// it without changing a word has still contributed something, and two people
// annotating the same untouched paragraph are not disagreeing about it.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { makeDocx, readDocx, graftComments, commentIdsIn, commentSpans } from '../src/engine/docx.js';
import { compareBlocks } from '../src/engine/diff.js';
import { markChanges } from '../src/engine/tracked.js';
import { Workspace } from '../src/engine/repo.js';

const COMMENTS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments';
const COMMENTS_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml';

function tmp(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `plm-${name}-`));
}

// Puts a Word comment on one paragraph: the markers in the body, and the
// author and text in the part the markers point at.
function comment(buf, paragraph, { id = '1', author, text }) {
  const zip = new AdmZip(buf);
  const body = zip.readAsText('word/document.xml').replace(
    `<w:p><w:r><w:t xml:space="preserve">${paragraph}</w:t></w:r></w:p>`,
    `<w:p><w:commentRangeStart w:id="${id}"/>`
    + `<w:r><w:t xml:space="preserve">${paragraph}</w:t></w:r>`
    + `<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r></w:p>`);
  zip.updateFile('word/document.xml', Buffer.from(body, 'utf8'));

  const entry = zip.getEntry('word/comments.xml');
  const held = entry
    ? zip.readAsText(entry).replace(/^[\s\S]*?<w:comments[^>]*>/, '').replace('</w:comments>', '')
    : '';
  const part = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + held
    + `<w:comment w:id="${id}" w:author="${author}" w:initials="X" w:date="2026-09-13T10:00:00Z">`
    + `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p></w:comment>`
    + '</w:comments>';
  if (entry) zip.updateFile('word/comments.xml', Buffer.from(part, 'utf8'));
  else zip.addFile('word/comments.xml', Buffer.from(part, 'utf8'));

  const rels = zip.readAsText('word/_rels/document.xml.rels');
  if (!rels.includes(COMMENTS_REL)) {
    zip.updateFile('word/_rels/document.xml.rels', Buffer.from(rels.replace('</Relationships>',
      `<Relationship Id="rId90" Type="${COMMENTS_REL}" Target="comments.xml"/></Relationships>`), 'utf8'));
  }
  const ct = zip.readAsText('[Content_Types].xml');
  if (!ct.includes('comments.xml')) {
    zip.updateFile('[Content_Types].xml', Buffer.from(ct.replace('</Types>',
      `<Override PartName="/word/comments.xml" ContentType="${COMMENTS_TYPE}"/></Types>`), 'utf8'));
  }
  return zip.toBuffer();
}

// Runs one merge and hands back what a reader of the merged file would find.
function combine({ base, ours, theirs }) {
  const root = tmp('comments');
  const ws = new Workspace(root);
  ws.setConfig({ ...ws.config(), author: 'Abhik Roy' });
  const src = path.join(root, 'notes.docx');
  fs.writeFileSync(src, base);
  const docId = ws.addDocument(src, { author: 'Abhik Roy' });
  const main = ws.store(docId).refs().head;

  ws.branch(docId, 'jerry-garcia/main');
  fs.writeFileSync(ws.workingPath(docId, 'jerry-garcia/main'), theirs);
  ws.commitWorkingFile(docId, { author: 'Jerry Garcia' });

  ws.checkout(docId, main);
  fs.writeFileSync(ws.workingPath(docId, main), ours);
  ws.commitWorkingFile(docId, { author: 'Abhik Roy' });

  const { commit, conflicts } = ws.merge(docId, 'jerry-garcia/main', main, { author: 'Abhik Roy' });
  const store = ws.store(docId);
  const zip = new AdmZip(store.getObject(commit.blob));
  const body = zip.readAsText('word/document.xml');
  const part = zip.getEntry('word/comments.xml') ? zip.readAsText('word/comments.xml') : '';
  return {
    conflicts: conflicts.length,
    body,
    part,
    authors: [...part.matchAll(/w:author="([^"]+)"/g)].map(m => m[1]),
    notes: [...part.matchAll(/<w:comment\b[\s\S]*?<w:t[^>]*>([^<]*)</g)].map(m => m[1]),
    referenced: [...body.matchAll(/<w:commentReference w:id="(-?\d+)"\/>/g)].map(m => m[1]),
    defined: [...part.matchAll(/<w:comment w:id="(-?\d+)"/g)].map(m => m[1]),
  };
}

const THREE = ['Opening line', 'Middle line', 'Closing line'];

test('a note left on a paragraph nobody edited still arrives', () => {
  const r = combine({
    base: makeDocx(THREE),
    ours: makeDocx(['Opening line, rewritten', 'Middle line', 'Closing line']),
    theirs: comment(makeDocx(THREE), 'Middle line',
      { author: 'Jerry Garcia', text: 'Can we push this a week?' }),
  });
  assert.equal(r.conflicts, 0, 'a note is not a disagreement');
  assert.deepEqual(r.authors, ['Jerry Garcia']);
  assert.deepEqual(r.notes, ['Can we push this a week?']);
});

test('two notes on one untouched paragraph both survive and it stays one paragraph', () => {
  const r = combine({
    base: makeDocx(THREE),
    ours: comment(makeDocx(THREE), 'Middle line',
      { id: '1', author: 'Abhik Roy', text: 'I think this reads well.' }),
    theirs: comment(makeDocx(THREE), 'Middle line',
      { id: '1', author: 'Jerry Garcia', text: 'Can we push this a week?' }),
  });
  // Word numbers comments per document, so both sides reached for id 1 on
  // notes that have nothing to do with each other. Telling them apart by
  // number loses one of them.
  assert.equal(r.authors.length, 2, 'both notes are kept');
  assert.equal(new Set(r.defined).size, 2, 'the colliding numbers were pulled apart');
  assert.equal((r.body.match(/Middle line/g) || []).length, 1, 'the paragraph is not duplicated');
});

test('a note both copies already held does not arrive a second time', () => {
  const shared = comment(makeDocx(THREE), 'Middle line',
    { id: '1', author: 'Abhik Roy', text: 'Agreed before either of us forked.' });
  const r = combine({
    base: shared,
    ours: shared,
    theirs: comment(shared, 'Closing line',
      { id: '2', author: 'Jerry Garcia', text: 'One more thought.' }),
  });
  assert.equal(r.notes.filter(t => t.includes('Agreed before')).length, 1);
  assert.equal(r.authors.length, 2);
});

test('every reference in the merged body resolves, and nothing is left orphaned', () => {
  const r = combine({
    base: makeDocx(THREE),
    ours: comment(makeDocx(['Opening line, rewritten', 'Middle line', 'Closing line']), 'Middle line',
      { id: '1', author: 'Abhik Roy', text: 'Mine.' }),
    theirs: comment(makeDocx(THREE), 'Closing line',
      { id: '1', author: 'Jerry Garcia', text: 'Theirs.' }),
  });
  assert.ok(r.referenced.length >= 2);
  for (const id of r.referenced) assert.ok(r.defined.includes(id), `${id} resolves`);
  for (const id of r.defined) assert.ok(r.referenced.includes(id), `${id} is pointed at`);
});

// ---- Where a carried note lands --------------------------------------------

test('a carried note keeps the words it was written about', () => {
  const ours = '<w:p><w:r><w:t xml:space="preserve">review the </w:t></w:r>'
    + '<w:r><w:rPr><w:b/></w:rPr><w:t>pricing table</w:t></w:r>'
    + '<w:r><w:t xml:space="preserve"> before Friday</w:t></w:r></w:p>';
  const theirs = '<w:p><w:r><w:t xml:space="preserve">review the </w:t></w:r>'
    + '<w:commentRangeStart w:id="5"/><w:r><w:t>pricing table</w:t></w:r>'
    + '<w:commentRangeEnd w:id="5"/><w:r><w:commentReference w:id="5"/></w:r>'
    + '<w:r><w:t xml:space="preserve"> before Friday</w:t></w:r></w:p>';

  const out = graftComments(ours, theirs);
  const spans = commentSpans(out);

  assert.deepEqual(spans.get('5'), { start: 'review the '.length, end: 'review the pricing table'.length },
    'the note covers the same words, not the whole paragraph');
  assert.equal((out.match(/<w:b\/>/g) || []).length, 1, 'the bold on those words is untouched');
});

test('a note whose words cannot be found lands on the paragraph rather than on a guess', () => {
  const ours = '<w:p><w:r><w:t xml:space="preserve">review the pricing table</w:t></w:r></w:p>';
  const theirs = '<w:p><w:commentRangeStart w:id="5"/>'
    + '<w:r><w:t xml:space="preserve">a sentence this copy never had</w:t></w:r>'
    + '<w:commentRangeEnd w:id="5"/><w:r><w:commentReference w:id="5"/></w:r></w:p>';

  const out = graftComments(ours, theirs);
  const spans = commentSpans(out);

  assert.deepEqual(spans.get('5'), { start: 0, end: 'review the pricing table'.length });
  assert.ok(commentIdsIn(out).includes('5'), 'the note is kept rather than dropped');
});

test('a note whose words appear twice lands on the paragraph rather than on the wrong one', () => {
  const ours = '<w:p><w:r><w:t xml:space="preserve">see below. see below. done</w:t></w:r></w:p>';
  const theirs = '<w:p><w:r><w:t xml:space="preserve">see below. </w:t></w:r>'
    + '<w:commentRangeStart w:id="7"/><w:r><w:t>see below.</w:t></w:r>'
    + '<w:commentRangeEnd w:id="7"/><w:r><w:commentReference w:id="7"/></w:r>'
    + '<w:r><w:t xml:space="preserve"> done</w:t></w:r></w:p>';

  const out = graftComments(ours, theirs);
  assert.deepEqual(commentSpans(out).get('7'), { start: 0, end: 'see below. see below. done'.length },
    'ambiguity is answered with the paragraph, not with a coin toss');
});

test('a note the paragraph already holds is not added again', () => {
  const held = '<w:p><w:commentRangeStart w:id="1"/><w:r><w:t>a line</w:t></w:r>'
    + '<w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r></w:p>';
  assert.equal(graftComments(held, held), held);
});

// ---- A comment is a change --------------------------------------------------

test('a version whose only change is a comment does not read as nothing', () => {
  const plain = makeDocx(['An opening line', 'Middle line', 'A closing line']);
  const noted = comment(plain, 'Middle line',
    { author: 'Jerry Garcia', text: 'Can we push this a week?' });

  const before = readDocx(plain).blocks;
  const after = readDocx(noted).blocks;
  const r = compareBlocks(before, after);

  // No words changed, so every text measure reports nothing. The comment has
  // to be counted on its own.
  assert.equal(r.stats.commented, 1, 'the comment is counted');
  const row = r.rows.find(x => x.type === 'commented');
  assert.ok(row, 'the paragraph it sits on is singled out');
  assert.equal(row.added, 1);
  assert.equal(row.removed, 0);
  assert.equal(row.text, 'Middle line', 'the paragraph itself is reported unchanged');
});

test('the comparison reports what the comment says, not only that one exists', () => {
  const root = tmp('said');
  const ws = new Workspace(root);
  const src = path.join(root, 'notes.docx');
  fs.writeFileSync(src, makeDocx(['An opening line', 'Middle line', 'A closing line']));
  const docId = ws.addDocument(src, { author: 'Abhik Roy' });
  const store = ws.store(docId);
  const first = store.refs().branches.main;

  const noted = comment(makeDocx(['An opening line', 'Middle line', 'A closing line']), 'Middle line',
    { author: 'Jerry Garcia', text: 'I am not sure this is the correct term to use here.' });
  const second = store.addCommit({
    blob: store.putObject(noted), parents: [first], branch: 'main',
    author: 'Jerry Garcia', message: 'Arrived by sync',
  });

  const row = ws.compare(docId, first, second.id).rows.find(x => x.type === 'commented');
  assert.ok(row, 'the paragraph that gained the comment is singled out');
  assert.equal(row.comments.length, 1, 'the comment itself came along');
  assert.equal(row.comments[0].author, 'Jerry Garcia');
  assert.match(row.comments[0].text, /correct term to use here/,
    'a reader is told what was asked rather than sent to the document to find out');
});

test('taking a comment away counts too', () => {
  const noted = comment(makeDocx(['An opening line', 'Middle line']), 'Middle line',
    { author: 'Jerry Garcia', text: 'Settled now.' });
  const r = compareBlocks(readDocx(noted).blocks, readDocx(makeDocx(['An opening line', 'Middle line'])).blocks);
  const row = r.rows.find(x => x.type === 'commented');
  assert.ok(row);
  assert.equal(row.removed, 1);
  assert.equal(row.added, 0);
});

test('a paragraph that gained a comment is not marked as rewritten', () => {
  const plain = makeDocx(['An opening line', 'Middle line', 'A closing line']);
  const noted = comment(plain, 'Middle line',
    { author: 'Jerry Garcia', text: 'Worth a look.' });

  const marked = markChanges(plain, noted, 'Jerry Garcia');
  // Nothing in the words moved, so there is nothing to strike through. The
  // file is used as it stands.
  if (marked) {
    const xml = readDocx(marked).blocks.map(b => b.xml).join('');
    assert.ok(!/<w:delText/.test(xml), 'no sentence is struck out over a comment');
  }
});

// ---- What a tracked change promises -----------------------------------------
// Accepting every mark must give the new version and rejecting every mark
// must give the old one. The failure these guard against is easy to miss:
// every word is present but paragraphs end up in the wrong order.

const acceptAll = (xml) => xml
  .replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, '')
  .replace(/<w:ins\b[^>]*>([\s\S]*?)<\/w:ins>/g, '$1');
const rejectAll = (xml) => xml
  .replace(/<w:ins\b[^>]*>[\s\S]*?<\/w:ins>/g, '')
  .replace(/<w:del\b[^>]*>([\s\S]*?)<\/w:del>/g, '$1')
  .replace(/<w:delText(\s[^>]*)?>/g, '<w:t$1>').replace(/<\/w:delText>/g, '</w:t>');
// Runs inside a paragraph join with nothing between them; only the paragraph
// break separates words.
const paragraphsOf = (xml) => xml.split('</w:p>')
  .map(p => [...p.matchAll(/<w:t[^>]*>([^<]*)</g)].map(m => m[1]).join(''))
  .filter(t => t.length);

function bothWays(before, after) {
  const marked = markChanges(makeDocx(before), makeDocx(after), 'Priya');
  assert.ok(marked, 'there was something to mark');
  const xml = readDocx(marked).blocks.map(b => b.xml).join('');
  assert.deepEqual(paragraphsOf(acceptAll(xml)), after, 'accepting everything gives the new version');
  assert.deepEqual(paragraphsOf(rejectAll(xml)), before, 'rejecting everything gives the old version');
}

test('a rewritten paragraph can be accepted or rejected back to either version', () => {
  bothWays(['One line', 'Two line', 'Three line'],
           ['One line', 'Two lines rewritten', 'Three line']);
});

test('a paragraph that moved and was rewritten is shown where it was and where it is', () => {
  // In place it cannot be both: rejecting would leave the old words sitting
  // in the new position, which is not where they were.
  bothWays(['One line', 'Two line', 'Three line', 'Four line'],
           ['Four line rewritten', 'One line', 'Two line', 'Three line']);
});

test('two paragraphs that swapped over survive both answers', () => {
  bothWays(['Alpha here', 'Beta there', 'Gamma everywhere'],
           ['Beta there', 'Alpha here', 'Gamma everywhere']);
});

test('a removal keeps its place among the paragraphs that stayed', () => {
  bothWays(['One line', 'Two line', 'Three line'], ['One line', 'Three line']);
});

test('a removal at the very end still comes back', () => {
  bothWays(['One line', 'Two line'], ['One line']);
});
