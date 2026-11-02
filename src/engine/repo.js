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
import { compareBlocks } from './diff.js';
import { merge3 } from './merge.js';
import { markChanges } from './tracked.js';
import { similarity } from './diff.js';

// Rebuilds a disagreement as one set of paragraphs with only the differing
// words marked, or returns null when that cannot be done honestly.
//
// Two conditions have to hold. The two readings must line up paragraph for
// paragraph, since pairing a different number of them would be guesswork
// about which answers which. And each pair must still be recognisably the
// same paragraph: below the threshold the two are not one paragraph edited
// but two unrelated ones, and a word comparison of those produces a jumble
// of shared articles and prepositions that reads as though both people wrote
// nonsense.
const SAME_PARAGRAPH = 0.35;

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
        return {
          id: d, title: meta.title, archived: !!meta.archived,
          collection: meta.collection || null,
          branch: refs.head, branches: Object.keys(refs.branches),
          latest: head ? { label: head.label, ts: head.ts, author: head.author } : null,
          versions: Object.keys(commits).length,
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

  // Registers an existing .docx as a tracked document and records version one.
  // Builds a complete sample document so the whole application can be
  // explored alone, no second person required: several versions with notes,
  // a named draft, a published milestone, tasks, a discussion, and a
  // collaborator's branch that produces one clean merge and one honest
  // conflict when merged. Everything in it behaves exactly like real work.
  createDemoDocument() {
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
    const docId = this.addDocument(tmp, { author: 'You', title: 'Sample: Summer Tour Plan' });
    fs.unlinkSync(tmp);
    const store = this.store(docId);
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
      'You', 'Added the seventh city', now - 5 * day);

    const named = add('main', v('Summer Tour Plan',
      'The band plays seven cities in July.',
      'Budget: 45,000 for travel, crew, and insurance.',
      'Timeline: rehearsals in June, opening night July 3.'),
      'You', 'Raised the budget to cover insurance', now - 4 * day);
    this.nameVersion(docId, named.id, 'Venue draft');

    this.publish(docId, { author: 'You', ts: now - 3 * day });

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
      'You', 'Firmed up the rehearsal start', now - day / 2);
    store.setHead('main');
    this.checkout(docId, 'main');

    this.addTask(docId, { text: 'Confirm the Greek Theatre hold', assignee: 'Jerry Garcia' });
    const t2 = this.addTask(docId, { text: 'Book rehearsal space for June' });
    this.setTaskDone(docId, t2.id, true);
    this.addComment(docId, { author: 'Jerry Garcia', text: 'Opening July 3 is too soon. My copy has an alternative date; take a look when you can.', versionId: named.id });
    this.addComment(docId, { author: 'You', text: 'When we combine your copy, the document will show both dates so we can pick one together.' });
    return docId;
  }

  addDocument(filePath, { author, title } = {}) {
    const buf = fs.readFileSync(filePath);
    readDocx(buf); // validates the file before anything is written
    const docId = crypto.randomUUID().slice(0, 8);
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
    const docId = crypto.randomUUID().slice(0, 8);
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
    fs.writeFileSync(path.join(store.dir, 'commits.json'), JSON.stringify(commits, null, 1));
  }

  nameVersion(docId, commitId, name) {
    const store = this.store(docId);
    const commits = store.commits();
    if (!commits[commitId]) throw new Error('Unknown version');
    commits[commitId].name = name;
    fs.writeFileSync(path.join(store.dir, 'commits.json'), JSON.stringify(commits, null, 1));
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

  deleteDocument(docId) {
    fs.rmSync(path.join(this.root, 'repos', docId), { recursive: true, force: true });
  }

  exportVersion(docId, commitId, outPath) {
    const store = this.store(docId);
    const commit = store.commits()[commitId];
    fs.writeFileSync(outPath, store.getObject(commit.blob));
    return outPath;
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
