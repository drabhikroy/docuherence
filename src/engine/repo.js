// repo.js
// The high level API the app talks to. One Workspace holds many document
// repositories under a single root folder chosen by the user. Each public
// method maps to a visible action in the interface: add a document, save a
// version, name it, compare, branch, merge, revert, publish, archive.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Store, sha256 } from './store.js';
import { readDocx, buildDocx, makeDocx, wrapTracked, wordLevelConflict,
         commentIdsIn, withoutComments, graftComments } from './docx.js';
import { createTransplanter } from './transplant.js';
import { compareBlocks, myersDiff, similarity, SAME_PARAGRAPH } from './diff.js';
import { merge3 } from './merge.js';
import { markChanges } from './tracked.js';
import { pendingChanges, settleChanges } from './settle.js';
import { isPractice } from './practice.js';


// The longest a title or a copy name may run inside a working file name. Two
// of these plus the brackets stay well inside the 255 characters most file
// systems allow for a name, and inside the 260 Windows allows for a path.
const MAX_NAME_PART = 60;

function markChangedWords(ours, theirs, oursAuthor, theirsAuthor, nextId) {
  if (!ours.length || ours.length !== theirs.length) return null;
  const out = [];
  for (let i = 0; i < ours.length; i++) {
    const a = ours[i], b = theirs[i];
    if (!a.xml.startsWith('<w:p') || !b.xml.startsWith('<w:p')) return null;
    if (similarity(a.text, b.text) < SAME_PARAGRAPH) return null;
    const built = wordLevelConflict(a.xml, b.xml, oursAuthor, theirsAuthor, nextId());
    if (!built) return null;
    out.push(built);
  }
  return out;
}

// A paragraph kept in this copy's form may carry comments the other side
// added. Carry those comments across without replacing the paragraph, so this
// side's formatting is kept. The transplanter recognizes comments both sides
// already share, so they are not duplicated.
function withIncomingComments(item, tp) {
  if (!item.theirsXml) return item.xml;
  const mine = commentIdsIn(item.xml);
  if (!commentIdsIn(item.theirsXml).length) return item.xml;
  // Numbers are renumbered against this copy as the block comes across, and a
  // note this copy already holds is recognized by what it says and keeps the
  // number it already has. So after this call, a number appearing on both
  // sides really is one note, and graftComments can drop it safely.
  const theirs = tp.remapBlock(item.theirsXml);
  // When the two readings are the same paragraph apart from the notes on it,
  // their version can be taken whole and the commenter's own anchoring is
  // kept exactly as they placed it.
  if (!mine.length && withoutComments(theirs) === withoutComments(item.xml)) return theirs;
  return graftComments(item.xml, theirs);
}

// Document ids travel between machines inside bundles, so two people adding
// documents on their own must not pick the same one. Sixty four random bits
// make that vanishingly unlikely across any number of collaborators.
function newDocId() {
  return crypto.randomBytes(8).toString('hex');
}

// Copies everything one store holds that another lacks: stored content,
// versions, copies, tasks, and comments. Nothing already in the receiving
// store is changed, and a copy that went two ways keeps both lines.
function joinHistories(from, into) {
  for (const c of Object.values(from.commits())) {
    if (!into.hasObject(c.blob) && from.hasObject(c.blob)) {
      const p = into.objectPath(c.blob);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.copyFileSync(from.objectPath(c.blob), p);
    }
  }
  into.absorb(from.commits(), from.refs().branches);
  const extras = into.extras();
  const theirs = from.extras();
  const haveTask = new Set(extras.tasks.map(t => t.id));
  const haveNote = new Set(extras.discussions.map(d => d.id));
  for (const t of theirs.tasks || []) if (!haveTask.has(t.id)) extras.tasks.push(t);
  for (const d of theirs.discussions || []) if (!haveNote.has(d.id)) extras.discussions.push(d);
  into.setExtras(extras);
}

// How long a removed document waits in Recently removed before it is cleared
// away for good.
export const KEEP_REMOVED_MS = 30 * 24 * 60 * 60 * 1000;

// The opening words of a version, kept by content fingerprint so a list
// refreshed many times a minute reads each version's text only once.
const openings = new Map();
function openingWords(store, blob) {
  if (openings.has(blob)) return openings.get(blob);
  let text = '';
  try {
    const words = readDocx(store.getObject(blob)).blocks.map(b => (b.text || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    text = words.slice(0, 3).join(' \u00b7 ').slice(0, 140);
  } catch {}
  if (openings.size > 2000) openings.clear();
  openings.set(blob, text);
  return text;
}

export class Workspace {
  constructor(root) {
    this.root = root;
    fs.mkdirSync(path.join(root, 'repos'), { recursive: true });
    fs.mkdirSync(path.join(root, 'working'), { recursive: true });
  }

  configPath() { return path.join(this.root, 'workspace.json'); }

  config() {
    try { return JSON.parse(fs.readFileSync(this.configPath(), 'utf8')); }
    catch { return { author: '', collections: {}, syncFolder: null, importedBundles: [] }; }
  }

  setConfig(c) { fs.writeFileSync(this.configPath(), JSON.stringify(c, null, 1)); }

  listDocuments() {
    const reposDir = path.join(this.root, 'repos');
    return fs.readdirSync(reposDir)
      .filter(d => fs.existsSync(path.join(reposDir, d, 'meta.json')))
      .map(d => {
        const store = new Store(path.join(reposDir, d));
        const meta = store.meta();
        const refs = store.refs();
        const commits = store.commits();
        const head = commits[refs.branches[refs.head]];
        const all = Object.values(commits);
        return {
          id: d, title: meta.title, archived: !!meta.archived,
          collection: meta.collection || null,
          practice: isPractice(meta),
          branch: refs.head, branches: Object.keys(refs.branches),
          latest: head ? { label: head.label, ts: head.ts, author: head.author } : null,
          versions: all.length,
          // When it came in, and how it begins: two things that tell apart
          // documents sharing a title, which their titles cannot.
          created: meta.created || (all.length ? Math.min(...all.map(c => c.ts || Infinity)) : null),
          preview: head ? openingWords(store, head.blob) : '',
        };
      });
  }

  // Every folder a document owns is reached through here, so the id is
  // checked once, here, whatever asked for it. Ids are short and plain; one
  // holding a separator or a parent reference could name a folder outside
  // the workspace.
  store(docId) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(docId))) {
      throw new Error('Not a document id this program uses');
    }
    return new Store(path.join(this.root, 'repos', docId));
  }

  // The file an editor opens for one copy of one document. Titles are not
  // unique, and two documents sharing one file would each record the other's
  // saves, so each document gets a folder of its own, named by its id. The
  // file itself keeps the readable title and copy name, since that is what the
  // editor shows in its title bar.
  //
  // Both parts are shortened, because titles and copy names can arrive from
  // collaborators at any length, and a name past the limit of the file system
  // cannot be created at all.
  workingPath(docId, branch) {
    const store = this.store(docId);
    const safe = String(branch).replace(/[^\w.-]/g, '_').slice(0, MAX_NAME_PART);
    const title = String(store.meta().title || docId).replace(/[^\w .-]/g, '_')
      .slice(0, MAX_NAME_PART).trim() || docId;
    return path.join(this.root, 'working', docId, `${title} [${safe}].docx`);
  }

  // Builds a complete sample document so the whole application can be
  // explored alone, no second person required: several versions with notes,
  // a named draft, a published milestone, tasks, a discussion, and a
  // collaborator's branch that produces one clean merge and one honest
  // conflict when merged. Everything in it behaves exactly like real work.
  // The practice document is written under the person's own name, so its
  // history, marks, and colors read exactly as their real documents will.
  createDemoDocument({ author } = {}) {
    const me = author || 'You';
    const day = 86400000;
    const now = Date.now();
    const v = (title, opening, budget, timeline) => makeDocx([
      title, opening, budget, timeline,
      'Risks: weather at outdoor venues, and the usual surprises.',
      'Contact: tour office, extension 42.',
    ]);

    const tmp = path.join(this.root, `sample-${Date.now()}.docx`);
    fs.writeFileSync(tmp, v('Summer Tour Plan',
      'The band plays six cities in July.',
      'Budget: 40,000 for travel and crew.',
      'Timeline: rehearsals in June, opening night July 3.'));
    const docId = this.addDocument(tmp, { author: me, title: 'Sample: Summer Tour Plan' });
    fs.unlinkSync(tmp);
    const store = this.store(docId);
    store.setMeta({ ...store.meta(), practice: true });
    const refs = () => store.refs();
    const add = (branch, buf, author, message, ts, extra = {}) => store.addCommit({
      blob: store.putObject(buf), parents: [refs().branches[branch]], branch,
      author, message, ts, ...extra,
    });

    // A short honest history: an edit with a note, a named draft, and a
    // published milestone, spread over believable days.
    const commits = store.commits();
    const first = refs().branches.main;
    commits[first].ts = now - 6 * day;
    fs.writeFileSync(path.join(store.dir, 'commits.json'), JSON.stringify(commits, null, 1));

    add('main', v('Summer Tour Plan',
      'The band plays seven cities in July.',
      'Budget: 40,000 for travel and crew.',
      'Timeline: rehearsals in June, opening night July 3.'),
      me, 'Added the seventh city', now - 5 * day);

    const named = add('main', v('Summer Tour Plan',
      'The band plays seven cities in July.',
      'Budget: 45,000 for travel, crew, and insurance.',
      'Timeline: rehearsals in June, opening night July 3.'),
      me, 'Raised the budget to cover insurance', now - 4 * day);
    this.nameVersion(docId, named.id, 'Venue draft');

    this.publish(docId, { author: me, ts: now - 3 * day });

    // Jerry's branch grows from the milestone: one edit to a paragraph
    // nobody else touched (merges silently) and one to the timeline that
    // main also changed (a real conflict, resolved in Word).
    store.createBranch('jerry-garcia/main', refs().branches.main);
    add('jerry-garcia/main', v('Summer Tour Plan',
      'The band plays seven cities in July, closing at the Greek.',
      'Budget: 45,000 for travel, crew, and insurance.',
      'Timeline: rehearsals in June, opening night July 8.'),
      'Jerry Garcia', 'Closing show at the Greek, and pushed opening night', now - day);

    add('main', v('Summer Tour Plan',
      'The band plays seven cities in July.',
      'Budget: 45,000 for travel, crew, and insurance.',
      'Timeline: rehearsals begin June 10, opening night July 5.'),
      me, 'Firmed up the rehearsal start', now - day / 2);
    store.setHead('main');
    this.checkout(docId, 'main');

    this.addTask(docId, { text: 'Confirm the Greek Theatre hold', assignee: 'Jerry Garcia' });
    const t2 = this.addTask(docId, { text: 'Book rehearsal space for June' });
    this.setTaskDone(docId, t2.id, true);
    this.addComment(docId, { author: 'Jerry Garcia', text: 'Opening July 3 is too soon. My copy has an alternative date; take a look when you can.', versionId: named.id });
    this.addComment(docId, { author: me, text: 'When we combine your copy, the document will show both dates so we can pick one together.' });
    return docId;
  }

  // Registers an existing .docx as a tracked document and records version one.
  addDocument(filePath, { author, title } = {}) {
    const buf = fs.readFileSync(filePath);
    readDocx(buf); // validates the file before anything is written
    const docId = newDocId();
    const dir = path.join(this.root, 'repos', docId);
    const store = Store.init(dir, {
      title: title || path.basename(filePath, path.extname(filePath)),
      created: Date.now(),
    });
    const blob = store.putObject(buf);
    store.addCommit({ blob, parents: [], branch: 'main', author: author || 'me', message: 'First version' });
    this.checkout(docId, 'main');
    return docId;
  }

  // Creates a brand new blank document tracked from its first breath.
  createDocument(title, { author } = {}) {
    // Start with a blank page. The title is stored in the document metadata,
    // not written into the body.
    const buf = makeDocx(['']);
    const docId = newDocId();
    const dir = path.join(this.root, 'repos', docId);
    const store = Store.init(dir, { title, created: Date.now() });
    const blob = store.putObject(buf);
    store.addCommit({ blob, parents: [], branch: 'main', author: author || 'me', message: 'Created in Docuherence' });
    this.checkout(docId, 'main');
    return docId;
  }

  // Writes the head of a branch out to the working folder so Word can open
  // it. The watcher then turns every save in Word into a new version.
  // The working copy remembers which branch and which version it was cut
  // from. That memory is what makes collision detection possible: when a
  // pull or a merge advances the branch while Word still holds a copy cut
  // from the older head, the next save must not build on history the person
  // never saw.
  workingMetaPath(docId) { return path.join(this.root, 'repos', docId, 'working.json'); }

  readWorkingMeta(docId) {
    try { return JSON.parse(fs.readFileSync(this.workingMetaPath(docId), 'utf8')); }
    catch { return null; }
  }

  writeWorkingMeta(docId, meta) {
    fs.writeFileSync(this.workingMetaPath(docId), JSON.stringify(meta, null, 1));
  }

  checkout(docId, branch) {
    const store = this.store(docId);
    const refs = store.refs();
    const head = store.commits()[refs.branches[branch]];
    if (!head) throw new Error(`Branch ${branch} has no versions`);
    const p = this.workingPath(docId, branch);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, store.getObject(head.blob));
    store.setHead(branch);
    this.writeWorkingMeta(docId, { branch, base: refs.branches[branch], file: p });
    return p;
  }

  // Like checkout, but marks everything that changed between fromCommitId and
  // the branch head as tracked changes by the head's author. Used when a
  // collaborator's work arrives, so it can be reviewed in the editor.
  //
  // The marked file differs from the stored version, so its hash is recorded
  // in the working metadata. Code that checks for unsaved work compares
  // against both hashes; otherwise the marks would look like unsaved typing,
  // later arrivals would stop updating the file, and the next save would
  // record the marks as content.
  checkoutShowingChanges(docId, branch, fromCommitId) {
    const p = this.checkout(docId, branch);
    const store = this.store(docId);
    const refs = store.refs();
    const headId = refs.branches[branch];
    const head = store.commits()[headId];
    const from = store.commits()[fromCommitId];
    if (!from || !head || fromCommitId === headId) return p;
    const marked = markChanges(store.getObject(from.blob), store.getObject(head.blob),
      head.author || 'a collaborator');
    if (!marked) return p;
    fs.writeFileSync(p, marked);
    this.writeWorkingMeta(docId, { branch, base: headId, file: p, marked: sha256(marked) });
    return p;
  }

  // Called when the working file changes on disk. Skips no op saves by
  // comparing content hashes, so touching the file does not spawn versions.
  commitWorkingFile(docId, { author, message } = {}) {
    const store = this.store(docId);
    const refs = store.refs();
    const wm = this.readWorkingMeta(docId);
    let branch = wm?.branch || refs.head;
    const p = wm?.file || this.workingPath(docId, branch);
    const buf = fs.readFileSync(p);
    let baseId = refs.branches[branch];
    const head = store.commits()[baseId];
    // Not a save if the file is identical to the recorded version, or to the
    // marked copy written by checkoutShowingChanges.
    const onDisk = sha256(buf);
    if (head && onDisk === head.blob) return null;
    if (wm && wm.marked && onDisk === wm.marked) return null;
    readDocx(buf); // refuses to record a half written or corrupt save

    // The branch moved while this copy was open, because a collaborator's
    // work arrived. Record this save on a parallel branch grown from the
    // version the person actually edited, so nothing is overwritten. The two
    // lines of work can be combined later.
    let parallelBranch = null;
    if (wm && wm.base && wm.base !== baseId) {
      const slugged = (author || 'me').toLowerCase().replace(/[^\w-]+/g, '-');
      let name = `${slugged}-parallel`;
      let n = 2;
      while (refs.branches[name]) name = `${slugged}-parallel-${n++}`;
      store.createBranch(name, wm.base);
      branch = name;
      baseId = wm.base;
      parallelBranch = name;
    }

    const blob = store.putObject(buf);
    const c = store.addCommit({
      blob, parents: [baseId], branch,
      // Stored messages are read by every collaborator, so the default names
      // no particular editor and does not address the reader as "you".
      author: author || 'me', message: message || 'Saved in an editor',
    });
    if (parallelBranch) store.setHead(branch);
    this.writeWorkingMeta(docId, { branch, base: c.id, file: p });
    return parallelBranch ? { ...c, parallelBranch } : c;
  }

  // Imports an externally edited copy of the document as the next version,
  // covering the classic emailed back Contract_final_v3 situation.
  importVersion(docId, filePath, { author, message } = {}) {
    const store = this.store(docId);
    const buf = fs.readFileSync(filePath);
    readDocx(buf);
    const refs = store.refs();
    const branch = refs.head;
    const blob = store.putObject(buf);
    const c = store.addCommit({
      blob, parents: [refs.branches[branch]], branch,
      author: author || 'me', message: message || `Imported ${path.basename(filePath)}`,
    });
    this.checkout(docId, branch);
    return c;
  }

  // External review. A copy of some version is sent to a reviewer and their
  // edited file comes back. Importing it grows a review branch from the
  // version they were sent, so compare shows exactly what they changed and
  // merge folds it in like any other branch.
  importReturnedCopy(docId, filePath, { fromCommitId, from, author } = {}) {
    const store = this.store(docId);
    const commits = store.commits();
    if (!commits[fromCommitId]) throw new Error('Unknown base version');
    const buf = fs.readFileSync(filePath);
    readDocx(buf);
    const refs = store.refs();
    const slugged = (from || 'external').toLowerCase().replace(/[^\w-]+/g, '-') || 'external';
    let name = `review-${slugged}`;
    let n = 2;
    while (refs.branches[name]) name = `review-${slugged}-${n++}`;
    store.createBranch(name, fromCommitId);
    const blob = store.putObject(buf);
    const c = store.addCommit({
      blob, parents: [fromCommitId], branch: name,
      author: from || author || 'external reviewer',
      message: `Returned copy of ${commits[fromCommitId].label} imported`,
    });
    store.setHead(name);
    this.checkout(docId, name);
    return { commit: c, branch: name };
  }

  // Attaches or rewrites the note on a version, the little release message
  // that tells collaborators what changed without opening the file.
  describeVersion(docId, commitId, message) {
    const store = this.store(docId);
    const commits = store.commits();
    if (!commits[commitId]) throw new Error('Unknown version');
    commits[commitId].message = message;
    store.setCommits(commits);
  }

  nameVersion(docId, commitId, name) {
    const store = this.store(docId);
    const commits = store.commits();
    if (!commits[commitId]) throw new Error('Unknown version');
    commits[commitId].name = name;
    store.setCommits(commits);
  }

  // Reverting records the old content as a new version on top, so nothing is
  // ever lost and the trail stays honest.
  revert(docId, commitId, { author } = {}) {
    const store = this.store(docId);
    const commits = store.commits();
    const target = commits[commitId];
    if (!target) throw new Error('Unknown version');
    const refs = store.refs();
    const branch = refs.head;
    const c = store.addCommit({
      blob: target.blob, parents: [refs.branches[branch]], branch,
      author: author || 'me',
      message: `Went back to the version ${target.author || 'someone'} saved on `
        + new Date(target.ts).toLocaleDateString(undefined,
          { day: 'numeric', month: 'short', year: 'numeric' }),
    });
    this.checkout(docId, branch);
    return c;
  }

  publish(docId, { author, message, ts } = {}) {
    const store = this.store(docId);
    const refs = store.refs();
    const branch = refs.head;
    const head = store.commits()[refs.branches[branch]];
    if (!head) throw new Error('There is no version to mark as a milestone yet');
    return store.addCommit({
      blob: head.blob, parents: [refs.branches[branch]], branch,
      author: author || 'me', message: message || 'Published milestone', published: true, ts,
    });
  }

  branch(docId, name, { fromCommit } = {}) {
    const store = this.store(docId);
    const refs = store.refs();
    store.createBranch(name, fromCommit || refs.branches[refs.head]);
    this.checkout(docId, name);
  }

  versionBlocks(docId, commitId) {
    const store = this.store(docId);
    const commit = store.commits()[commitId];
    return readDocx(store.getObject(commit.blob));
  }

  compare(docId, oldCommitId, newCommitId) {
    const oldDoc = this.versionBlocks(docId, oldCommitId);
    const newDoc = this.versionBlocks(docId, newCommitId);
    const result = compareBlocks(oldDoc.blocks, newDoc.blocks);
    // A paragraph that only gained a comment is reported by the comparison as
    // having gained one, which is true and not much use on its own. The words
    // of the comment live in a different part of the package, so they are
    // attached here, where both are to hand.
    for (const row of result.rows) {
      if (row.type !== 'commented' || !row.addedIds) continue;
      row.comments = row.addedIds
        .map(id => (newDoc.comments || {})[id])
        .filter(Boolean);
    }
    return result;
  }

  // Merges sourceBranch into targetBranch. Regions changed on only one side
  // are taken as they are; regions changed on both are written as tracked
  // changes. The result is recorded as a version with two parents on the
  // target branch.
  merge(docId, sourceBranch, targetBranch, { author } = {}) {
    const store = this.store(docId);
    const refs = store.refs();
    const commits = store.commits();
    const oursId = refs.branches[targetBranch];
    const theirsId = refs.branches[sourceBranch];
    if (!oursId || !theirsId) throw new Error('Unknown branch');
    const baseId = store.mergeBase(oursId, theirsId) || oursId;
    const oursDoc = readDocx(store.getObject(commits[oursId].blob));
    const theirsDoc = readDocx(store.getObject(commits[theirsId].blob));
    const baseDoc = readDocx(store.getObject(commits[baseId].blob));
    const { merged, conflicts } = merge3(baseDoc.blocks, oursDoc.blocks, theirsDoc.blocks);

    // The target branch supplies the package shell, so its styles and
    // settings survive. Blocks arriving from the source branch pass through
    // the transplanter, which copies their images, hyperlinks, and other
    // relationship backed parts into the shell and rewrites the ids, so
    // pictures from both branches survive the merge.
    const tp = createTransplanter(oursDoc.zip, theirsDoc.zip);
    const oursAuthor = commits[oursId].author || targetBranch;
    const theirsAuthor = commits[theirsId].author || sourceBranch;
    let trackId = 100;
    const xmls = [];
    for (const item of merged) {
      if (item.conflict) {
        const c = item.conflict;
        // Conflicts are written as tracked changes: this branch's reading as
        // deletions by its author and the incoming reading as insertions by
        // theirs, settled with the editor's Accept and Reject commands.
        // Paired paragraphs are marked word by word; anything that cannot be
        // paired is marked as whole blocks. wrapTracked handles blocks that
        // already carry unaccepted revisions, so repeated merges without
        // settling in between still produce valid markup.
        const incoming = c.theirs.map(b => ({ ...b, xml: tp.remapBlock(b.xml) }));
        const wordLevel = markChangedWords(c.ours, incoming, oursAuthor, theirsAuthor,
          () => (trackId += 500));
        if (wordLevel) {
          xmls.push(...wordLevel);
        } else {
          // Paragraphs that cannot be rebuilt word by word, because they hold
          // a picture, a field, a footnote or a comment anchor, keep both
          // readings whole. Coarse and readable beats fine and wrong.
          xmls.push(...c.ours.map(b => wrapTracked(b.xml, 'del', oursAuthor, trackId += 500)));
          xmls.push(...incoming.map(b => wrapTracked(b.xml, 'ins', theirsAuthor, trackId += 500)));
        }
      } else if (item.origin === 'theirs') {
        xmls.push(tp.remapBlock(item.xml));
      } else {
        xmls.push(withIncomingComments(item, tp));
      }
    }
    tp.finalize();
    const buf = buildDocx(oursDoc, xmls);
    const blob = store.putObject(buf);
    const c = store.addCommit({
      blob, parents: [oursId, theirsId], branch: targetBranch,
      author: author || 'me',
      // Named for the person whose work came in rather than for the branch it
      // came from. Merged jerry-garcia/main tells a writer nothing.
      message: conflicts.length
        ? `Combined work from ${theirsAuthor}: ${conflicts.length} disagreement${conflicts.length === 1 ? '' : 's'} to settle`
        : `Combined work from ${theirsAuthor}`,
    });
    store.setHead(targetBranch);
    this.checkout(docId, targetBranch);
    return { commit: c, conflicts };
  }

  archive(docId, archived = true) {
    const store = this.store(docId);
    const meta = store.meta();
    meta.archived = archived;
    store.setMeta(meta);
  }

  rename(docId, title) {
    const store = this.store(docId);
    const meta = store.meta();
    meta.title = title;
    store.setMeta(meta);
  }

  setCollection(docId, collection) {
    const store = this.store(docId);
    const meta = store.meta();
    meta.collection = collection;
    store.setMeta(meta);
  }

  // Removing a document moves its whole history into Recently removed rather
  // than deleting it, so a slip of the hand costs nothing. The working files
  // stay where they are. Removed documents are cleared away for good after
  // KEEP_REMOVED_MS, or sooner if the person empties them by hand.
  removedRoot() { return path.join(this.root, 'removed'); }

  removeDocument(docId) {
    const store = this.store(docId);
    const meta = store.meta();
    fs.mkdirSync(this.removedRoot(), { recursive: true });
    const target = path.join(this.removedRoot(), docId);
    // A document removed, brought back, and removed again replaces the older
    // removal, which holds nothing the newer one lacks.
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(store.dir, target);
    fs.writeFileSync(path.join(target, 'removed.json'),
      JSON.stringify({ title: meta.title, removed: Date.now() }, null, 1));
  }

  listRemoved() {
    const dir = this.removedRoot();
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
      .filter(d => /^[A-Za-z0-9_-]{1,64}$/.test(d))
      .map(d => {
        let note = {};
        try { note = JSON.parse(fs.readFileSync(path.join(dir, d, 'removed.json'), 'utf8')); } catch {}
        const commits = new Store(path.join(dir, d)).commits();
        return {
          id: d,
          title: note.title || new Store(path.join(dir, d)).meta().title || 'Untitled',
          removed: Number(note.removed) || 0,
          versions: Object.keys(commits).length,
        };
      })
      .sort((a, b) => b.removed - a.removed);
  }

  // Brings a removed document back. If the same document has since returned
  // some other way, such as a collaborator sending it again, the two
  // histories are joined rather than one replacing the other.
  restoreRemoved(docId) {
    this.store(docId);
    const from = path.join(this.removedRoot(), docId);
    if (!fs.existsSync(path.join(from, 'meta.json'))) throw new Error('That document is no longer in Recently removed');
    const to = path.join(this.root, 'repos', docId);
    fs.rmSync(path.join(from, 'removed.json'), { force: true });
    if (!fs.existsSync(path.join(to, 'meta.json'))) {
      fs.renameSync(from, to);
      return docId;
    }
    joinHistories(new Store(from), new Store(to));
    fs.rmSync(from, { recursive: true, force: true });
    return docId;
  }

  // Clears removed documents for good: one by id, or every one removed
  // before a given moment.
  purgeRemoved({ docId = null, before = Infinity } = {}) {
    let cleared = 0;
    for (const r of this.listRemoved()) {
      if (docId ? r.id !== docId : !(r.removed < before)) continue;
      fs.rmSync(path.join(this.removedRoot(), r.id), { recursive: true, force: true });
      cleared++;
    }
    return cleared;
  }

  exportVersion(docId, commitId, outPath) {
    const store = this.store(docId);
    const commit = store.commits()[commitId];
    fs.writeFileSync(outPath, store.getObject(commit.blob));
    return outPath;
  }

  // ---- Who wrote this ------------------------------------------------------
  // For each paragraph of the latest version of a copy, the version that last
  // changed it: who saved it and when. This is the blame view programmers
  // know, worked out over paragraphs.
  //
  // The walk starts at the newest version with every paragraph unexplained
  // and steps back one version at a time. A paragraph that is identical in
  // the version before is handed back to it; one that is not was written in
  // this version. A combined version has two versions before it, and a
  // paragraph found unchanged in either goes back along that line, so work
  // that came in through a combine is credited to the person who wrote it,
  // not to whoever pressed Combine. Paragraphs still unexplained when the
  // walk reaches the first version were written there.
  whoWrote(docId, branch = null, { limit = 400 } = {}) {
    const store = this.store(docId);
    const commits = store.commits();
    const refs = store.refs();
    const headId = refs.branches[branch || refs.head];
    if (!headId) return [];
    const blocksOf = new Map();
    const read = (id) => {
      if (!blocksOf.has(id)) {
        try { blocksOf.set(id, readDocx(store.getObject(commits[id].blob)).blocks.map(b => b.key ?? b.text)); }
        catch { blocksOf.set(id, null); }
      }
      return blocksOf.get(id);
    };
    const head = read(headId);
    if (!head) return [];
    const credit = new Array(head.length).fill(null);
    // Each entry: a version, and which of its paragraphs stand for which
    // paragraphs of the newest version.
    let frontier = [{ id: headId, map: new Map(head.map((_, i) => [i, i])) }];
    let steps = 0;
    const describe = (id) => ({ commitId: id, author: commits[id].author || '', ts: commits[id].ts || 0 });
    // Everything older than a version, newest first, found once per version.
    const olderThan = new Map();
    const ancestorsOf = (id) => {
      if (olderThan.has(id)) return olderThan.get(id);
      const seen = new Set();
      const walk = [...(commits[id].parents || [])];
      while (walk.length) {
        const x = walk.pop();
        if (!x || seen.has(x) || !commits[x]) continue;
        seen.add(x);
        walk.push(...(commits[x].parents || []));
      }
      const list = [...seen].sort((a, b) => (commits[b].ts || 0) - (commits[a].ts || 0)).slice(0, limit);
      olderThan.set(id, list);
      return list;
    };
    const earliestHolder = (id, key) => {
      for (const older of ancestorsOf(id)) {
        const blocks = read(older);
        const at = blocks ? blocks.indexOf(key) : -1;
        if (at !== -1) return { id: older, at };
      }
      return null;
    };
    while (frontier.length && steps < limit) {
      // Newest first, so a paragraph is handed back along the most recent line.
      frontier.sort((x, y) => (commits[y.id].ts || 0) - (commits[x.id].ts || 0));
      const { id, map } = frontier.shift();
      steps++;
      const mine = read(id);
      const parents = (commits[id].parents || []).filter(p => commits[p]);
      const left = new Map(map);
      for (const p of parents) {
        const older = read(p);
        if (!older || !left.size) continue;
        const handed = new Map();
        for (const step of myersDiff(older, mine)) {
          if (step.op !== 'eq' || !left.has(step.b)) continue;
          handed.set(step.a, left.get(step.b));
          left.delete(step.b);
        }
        if (!handed.size) continue;
        const queued = frontier.find(f => f.id === p);
        if (queued) for (const [k, v] of handed) queued.map.set(k, v);
        else frontier.push({ id: p, map: handed });
      }
      // A paragraph new to this version may still be someone else's words:
      // a disagreement settled in their favor, or an older version brought
      // back. If the same paragraph stands in an earlier version reachable
      // from here, it goes back to the newest such version instead.
      for (const [at, target] of left) {
        const earlier = earliestHolder(id, mine[at]);
        if (!earlier) { credit[target] = describe(id); continue; }
        const queued = frontier.find(f => f.id === earlier.id);
        if (queued) queued.map.set(earlier.at, target);
        else frontier.push({ id: earlier.id, map: new Map([[earlier.at, target]]) });
      }
    }
    // Anything the limit cut off belongs to the oldest version reached.
    for (const f of frontier) for (const target of f.map.values()) {
      if (!credit[target]) credit[target] = { ...describe(f.id), atLeast: true };
    }
    return credit;
  }

  // ---- Bringing back part of an older version -----------------------------
  // Puts one paragraph of an older version back into the latest version of
  // the copy being viewed, and records that as a new version. The paragraph
  // is located by a comparison of the two, so the caller names it by the row
  // the comparison showed: an edited paragraph is put back in place of its
  // newer form, and a removed one goes back after the paragraph it used to
  // follow. Pictures and links inside it come across with it.
  bringBack(docId, olderId, row, { author } = {}) {
    const store = this.store(docId);
    const commits = store.commits();
    const refs = store.refs();
    const branch = refs.head;
    const headId = refs.branches[branch];
    if (!commits[olderId] || !commits[headId]) throw new Error('Unknown version');
    const older = readDocx(store.getObject(commits[olderId].blob));
    const now = readDocx(store.getObject(commits[headId].blob));
    const { rows } = compareBlocks(older.blocks, now.blocks);
    const match = rows.find(r => r.a === row.a && r.type === row.type
      && (row.b === undefined || r.b === row.b));
    if (!match || !['edited', 'deleted', 'movedFrom'].includes(match.type)) {
      throw new Error('That paragraph cannot be brought back from here');
    }
    const tp = createTransplanter(now.zip, older.zip);
    const incoming = tp.remapBlock(older.blocks[match.a].xml);
    const out = now.blocks.map(b => b.xml);
    if (match.type === 'edited') {
      out[match.b] = incoming;
    } else {
      // After the nearest earlier paragraph that both versions share.
      let at = 0;
      for (const r of rows) {
        if (r.type === 'same' && r.a < match.a) at = Math.max(at, r.b + 1);
        if (r.type === 'commented' && r.a < match.a) at = Math.max(at, r.b + 1);
      }
      out.splice(at, 0, incoming);
    }
    tp.finalize();
    const buf = buildDocx(now, out);
    const c = store.addCommit({
      blob: store.putObject(buf), parents: [headId], branch,
      author: author || 'me',
      message: `Brought back a paragraph from the version ${commits[olderId].author || 'someone'} saved on `
        + new Date(commits[olderId].ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }),
    });
    this.checkout(docId, branch);
    return c;
  }

  // ---- Change report -------------------------------------------------------
  // A Word file holding the newer of two versions with every difference from
  // the older marked as a tracked change under the name of whoever saved the
  // newer one. Anyone can read it in Word without Docuherence. Returns null
  // when the two read the same.
  changeReport(docId, olderId, newerId) {
    const store = this.store(docId);
    const commits = store.commits();
    if (!commits[olderId] || !commits[newerId]) throw new Error('Unknown version');
    return markChanges(store.getObject(commits[olderId].blob),
      store.getObject(commits[newerId].blob), commits[newerId].author || 'Docuherence');
  }

  // ---- Settling tracked changes --------------------------------------------
  // The changes waiting for a decision in the latest version of the copy
  // being viewed.
  pendingChanges(docId) {
    const store = this.store(docId);
    const refs = store.refs();
    const head = store.commits()[refs.branches[refs.head]];
    if (!head) return [];
    return pendingChanges(store.getObject(head.blob));
  }

  // Applies decisions and records the result as one new version. Returns
  // null when no decision applied.
  settle(docId, decisions, { author } = {}) {
    const store = this.store(docId);
    const commits = store.commits();
    const refs = store.refs();
    const branch = refs.head;
    const headId = refs.branches[branch];
    if (!commits[headId]) throw new Error('There is no version to settle yet');
    const buf = settleChanges(store.getObject(commits[headId].blob), decisions || {});
    if (!buf) return null;
    const count = Object.keys(decisions || {}).length;
    const c = store.addCommit({
      blob: store.putObject(buf), parents: [headId], branch,
      author: author || 'me',
      message: `Settled ${count} change${count === 1 ? '' : 's'}`,
    });
    this.checkout(docId, branch);
    return c;
  }

  // ---- Checking the history ------------------------------------------------
  // Reads back everything stored for every document and confirms it is whole:
  // every version's content is present, unpacks, and still matches the
  // fingerprint it was filed under, every earlier version a version names is
  // there, and every copy points at a version that exists. Problems are
  // reported in words, never repaired silently.
  verify() {
    const report = { documents: 0, versions: 0, problems: [] };
    for (const d of this.listDocuments()) {
      report.documents++;
      const store = this.store(d.id);
      const commits = store.commits();
      const refs = store.refs();
      const checked = new Set();
      for (const [id, c] of Object.entries(commits)) {
        report.versions++;
        for (const p of c.parents || []) {
          if (!commits[p]) report.problems.push({ docId: d.id, title: d.title, what: 'missing-earlier', commitId: id });
        }
        if (checked.has(c.blob)) continue;
        checked.add(c.blob);
        try {
          if (sha256(store.getObject(c.blob)) !== c.blob) throw new Error('mismatch');
        } catch (err) {
          report.problems.push({
            docId: d.id, title: d.title, commitId: id,
            what: fs.existsSync(store.objectPath(c.blob)) ? 'damaged' : 'missing',
          });
        }
      }
      for (const [name, head] of Object.entries(refs.branches)) {
        if (!commits[head]) report.problems.push({ docId: d.id, title: d.title, what: 'copy-without-version', branch: name });
      }
    }
    return report;
  }

  // Tasks and discussions live beside the version graph and travel inside
  // bundles, so a shared document carries its to do list and its threads.
  addTask(docId, { text, assignee, due }) {
    const store = this.store(docId);
    const extras = store.extras();
    const task = { id: crypto.randomUUID().slice(0, 8), text, assignee: assignee || null, due: due || null, done: false, ts: Date.now() };
    extras.tasks.push(task);
    store.setExtras(extras);
    return task;
  }

  setTaskDone(docId, taskId, done) {
    const store = this.store(docId);
    const extras = store.extras();
    const t = extras.tasks.find(t => t.id === taskId);
    if (t) { t.done = done; store.setExtras(extras); }
  }

  addComment(docId, { author, text, versionId }) {
    const store = this.store(docId);
    const extras = store.extras();
    const c = { id: crypto.randomUUID().slice(0, 8), author, text, versionId: versionId || null, ts: Date.now() };
    extras.discussions.push(c);
    store.setExtras(extras);
    return c;
  }
}
