// Exercises the main process itself.
//
// Every other suite here stops at the bridge: the interface tests mock it and
// the engine tests sit below it, so this is the one suite that reaches main.js.
// Electron and the engine are stood in for; the file under test is the real
// one.
//
// Run with: npm run test:main, which npm test also runs.
// It lives in its own folder so the plain test glob does not pick it up: it
// needs Node's module mocking flag, and every other suite is better off
// without it.

import test, { mock } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import {
  WORK, WORKING_FILE, resetWorkspaceFile,
  electron, sync, repo, store, edit, bundle,
} from './mocks/harness.js';

const engine = (name) => new URL(`../../src/engine/${name}`, import.meta.url).href;

resetWorkspaceFile();
process.env.DOCUHERENCE_HOME = WORK;

mock.module('electron', { namedExports: electron });
mock.module(engine('sync.js'), { namedExports: sync.module });
mock.module(engine('repo.js'), { namedExports: { Workspace: repo.Workspace, KEEP_REMOVED_MS: 30 * 86400000 } });
mock.module(engine('store.js'), { namedExports: store });
mock.module(engine('edit.js'), { namedExports: edit });
mock.module(engine('bundle.js'), { namedExports: bundle });

// The sync loop and the heartbeat are intervals. Holding on to their callbacks
// lets a test run one pass without waiting for the clock.
const intervals = [];
const realSetInterval = global.setInterval;
global.setInterval = (fn, ms) => {
  intervals.push({ fn, ms });
  const t = realSetInterval(() => {}, 1e9);
  t.unref();
  return t;
};

await import('../../main.js');
await new Promise(r => setImmediate(r));

// Calls arrive as they would from the application's own page.
const PAGE = new URL('../../src/ui/index.html', import.meta.url).href;
const call = (name, ...args) => electron.handlers.get(name)({ senderFrame: { url: PAGE } }, ...args);
const syncPass = () => intervals.find(i => i.ms === 15_000).fn();
const heartbeat = () => intervals.filter(i => i.ms === 10_000).at(-1).fn();
const touch = (when) => fs.utimesSync(WORKING_FILE, new Date(when), new Date(when));

// ---- Two collaborators on one machine ---------------------------------------

test('a second instance can be given a workspace of its own', () => {
  // Without this the two collaborators share one workspace and one author name,
  // and testing collaboration on a single machine is impossible.
  assert.deepEqual(electron.calls.setPath.at(-1), ['userData', WORK]);
});

// ---- What records a version -------------------------------------------------
// Two things record on purpose: the watcher, when the person saves in their
// editor, and Save as a version on the page. Everything else records only to
// keep work that would otherwise be destroyed.

test('opening in an editor neither replaces the file nor records it', () => {
  repo.setWorkingMeta({ branch: 'main', file: WORKING_FILE });
  repo.log.checkouts.length = 0;
  repo.log.commits.length = 0;
  call('doc:open', 'doc1', 'main');
  assert.deepEqual(repo.log.checkouts, [], 'the file was replaced');
  assert.deepEqual(repo.log.commits, [], 'the handover was recorded without being asked');
});

test('opening a copy that is not checked out still checks it out', () => {
  // The guard must not turn a genuine change of copy into a refusal to switch.
  repo.setWorkingMeta({ branch: 'review', file: WORKING_FILE });
  repo.log.checkouts.length = 0;
  call('doc:open', 'doc1', 'main');
  assert.deepEqual(repo.log.checkouts.at(-1), ['doc1', 'main']);
  repo.setWorkingMeta({ branch: 'main', file: WORKING_FILE });
});

test('reading a document records nothing at all', () => {
  repo.setDirty(true);
  repo.log.commits.length = 0;
  repo.log.checkouts.length = 0;
  call('doc:model', 'doc1', 'main');
  repo.setDirty(false);
  assert.deepEqual(repo.log.commits, [], 'looking at a document recorded a version');
  assert.deepEqual(repo.log.checkouts, [], 'looking at a document replaced the file');
});

test('work the person never saved is not turned into a version behind them', () => {
  // Writing page edits into the file so an editor can open them is not saving.
  repo.setDirty(true);
  repo.log.commits.length = 0;
  sync.setArriving(null);
  syncPass();
  repo.setDirty(false);
  assert.deepEqual(repo.log.commits, [], 'unsaved work was recorded without being asked');
});

test('switching copies keeps work that was never saved', () => {
  repo.setDirty(true);
  repo.log.commits.length = 0;
  call('doc:checkout', 'doc1', 'review');
  repo.setDirty(false);
  assert.deepEqual(repo.log.commits.at(-1), ['doc1', 'Saved outside Docuherence'],
    'the file was replaced and the unsaved work went with it');
});

test('switching copies with nothing unsaved records nothing', () => {
  repo.log.commits.length = 0;
  call('doc:checkout', 'doc1', 'review');
  assert.deepEqual(repo.log.commits, [], 'a version appeared out of nothing');
});

// ---- Work reaching the other side -------------------------------------------

test('a version recorded from a save in an editor reaches the folder', () => {
  sync.log.pushes.length = 0;
  const watcher = sync.watchers.at(-1);
  assert.ok(watcher, 'opening the document should have started a watcher');
  watcher.opts.onVersion({ id: 'c2', label: 'Version 3' });
  assert.deepEqual(sync.log.pushes, ['doc1']);
});

test('a missing collaboration folder neither throws nor loses the work', () => {
  sync.setPushFails(true);
  sync.log.pushes.length = 0;
  const watcher = sync.watchers.at(-1);
  assert.doesNotThrow(() => watcher.opts.onVersion({ id: 'c3', label: 'Version 4' }));
  assert.deepEqual(sync.log.pushes, [], 'nothing should have reached the folder');

  sync.setPushFails(false);
  syncPass();
  assert.deepEqual(sync.log.pushes, ['doc1'], 'the held work was never retried');
});

test('a quiet workspace costs nothing on a sync pass', () => {
  sync.log.pushes.length = 0;
  const before = sync.log.pulls;
  syncPass();
  assert.equal(sync.log.pulls, before + 1, 'the pass should still pull');
  assert.deepEqual(sync.log.pushes, [], 'nothing changed, so nothing should be pushed');
});

// ---- Work arriving ----------------------------------------------------------

test('a pull that brings new work updates the file the person opens', () => {
  repo.log.checkouts.length = 0;
  sync.setArriving('c9');
  syncPass();
  sync.setArriving(null);
  assert.deepEqual(repo.log.checkouts.at(-1), ['doc1', 'main'],
    'the timeline moved but the working copy was left on the old version');
});

test('an arriving version never replaces a file holding unsaved work', () => {
  repo.setDirty(true);
  repo.log.checkouts.length = 0;
  sync.setArriving('c77');
  syncPass();
  sync.setArriving(null);
  repo.setDirty(false);
  assert.deepEqual(repo.log.checkouts, [],
    'the file was replaced and the unsaved work went with it');
});

test('a pull that brings nothing leaves the working copy alone', () => {
  sync.setArriving(null);
  repo.log.checkouts.length = 0;
  syncPass();
  assert.deepEqual(repo.log.checkouts, [],
    'the file was replaced even though nothing new arrived');
});

// ---- Editing on the page ----------------------------------------------------

test('a structural edit is refused when the document moved underneath it', () => {
  const stale = call('doc:structure', 'doc1', 'insert', 0, 'text', 'a fingerprint that cannot match');
  assert.deepEqual(stale, { stale: true });
});

test('a structural edit proceeds when the fingerprint matches', () => {
  const { fingerprint } = call('doc:model', 'doc1', 'main');
  const r = call('doc:structure', 'doc1', 'insert', 0, 'text', fingerprint);
  assert.ok(!r.stale, 'a matching fingerprint was refused');
  assert.ok(r.fingerprint, 'the caller needs the new fingerprint to keep editing');
});

test('a refused edit hands back what the page needs to catch up', () => {
  const r = call('doc:applyEdits', 'doc1', [], null, 'a fingerprint that cannot match');
  assert.equal(r.stale, true);
  assert.ok(r.fingerprint, 'the page was left with no way to recover');
  assert.ok(r.model, 'the page was left with no fresh model');
});

// ---- Presence means editing right now ---------------------------------------

test('a document left open all session stops claiming an editor is at work', () => {
  // Nothing tells the application that an editor was closed, so the heartbeat
  // followed the session and every document ever opened kept announcing.
  touch(Date.now() - 60 * 60 * 1000);
  sync.log.presenceClears.length = 0;
  sync.log.presenceWrites.length = 0;
  heartbeat();
  assert.deepEqual(sync.log.presenceWrites, [], 'an idle file still announced an editor');
  assert.deepEqual(sync.log.presenceClears, ['doc1'], 'the stale claim was never withdrawn');
});

test('touching the file starts the announcement again', () => {
  touch(Date.now());
  sync.log.presenceWrites.length = 0;
  heartbeat();
  assert.deepEqual(sync.log.presenceWrites, ['doc1'], 'a file being worked on went unannounced');
});

test('closing the window stops announcing that this person is editing', () => {
  sync.log.presenceClears.length = 0;
  electron.appEvents.get('window-all-closed')();
  assert.deepEqual(sync.log.presenceClears, ['doc1'],
    'the presence file was left behind, so a closed window keeps claiming to edit');
});

// ---- Working files outside a document's own folder -------------------------
// A working file outside the document's own folder may be shared with another
// document of the same title. Opening such a copy moves it to the document's
// own folder without losing anything typed there.

const LEGACY_FILE = `${WORK}/A document [main].docx`;

function legacyCopy({ unsaved, claimedByAnother }) {
  fs.writeFileSync(LEGACY_FILE, 'a document');
  repo.setWorkingMeta({ branch: 'main', file: LEGACY_FILE });
  repo.setDirty(unsaved);
  repo.setPendingWork(unsaved ? 'c2' : null);
  repo.setOtherClaim(claimedByAnother ? LEGACY_FILE : null);
  repo.log.checkouts.length = 0;
  repo.log.commits.length = 0;
}

function restoreCopy() {
  repo.setWorkingMeta({ branch: 'main', file: WORKING_FILE });
  repo.setDirty(false);
  repo.setPendingWork(null);
  repo.setOtherClaim(null);
}

test('a copy under an old shared name moves to its own folder, keeping unsaved work', () => {
  legacyCopy({ unsaved: true, claimedByAnother: false });
  const r = call('doc:model', 'doc1', 'main');
  assert.deepEqual(repo.log.commits.map(c => c[1]), ['Saved outside Docuherence'],
    'work typed into the old file was not recorded before the move');
  assert.deepEqual(repo.log.checkouts, [['doc1', 'main']], 'the copy stayed under the shared name');
  assert.equal(r.path, WORKING_FILE);
  restoreCopy();
});

test('an old file another document also claims is moved away from but never recorded', () => {
  // Nobody can tell which document the typing in a shared file belongs to, so
  // recording it would put one document's words into another's history. The
  // old file is left on disk as it is.
  legacyCopy({ unsaved: true, claimedByAnother: true });
  call('doc:model', 'doc1', 'main');
  assert.deepEqual(repo.log.commits, [], 'a shared file was recorded into one history');
  assert.deepEqual(repo.log.checkouts, [['doc1', 'main']], 'the copy stayed under the shared name');
  assert.ok(fs.existsSync(LEGACY_FILE), 'the old file was removed');
  restoreCopy();
});

test('a copy already in its own folder is opened as it stands', () => {
  restoreCopy();
  repo.log.checkouts.length = 0;
  const r = call('doc:model', 'doc1', 'main');
  assert.deepEqual(repo.log.checkouts, [], 'a copy in the right place was replaced');
  assert.equal(r.path, WORKING_FILE);
});

test('an old file is not recorded once a same titled document has already moved away', () => {
  // The first of two documents to move leaves the other as the only one still
  // pointing at the old file, yet the old file may hold the first one's words.
  legacyCopy({ unsaved: true, claimedByAnother: false });
  repo.setOtherClaim(`${WORK}/doc2/A document [main].docx`);
  call('doc:model', 'doc1', 'main');
  assert.deepEqual(repo.log.commits, [], 'the old file was recorded into this history');
  assert.deepEqual(repo.log.checkouts, [['doc1', 'main']]);
  restoreCopy();
});

// ---- Receiving a document ----------------------------------------------------

test('the question before an import shows the sender and title as one plain line', async () => {
  // Both come from the file being imported. Line breaks could add lines of
  // their own to the question, and direction marks could make a name read
  // backward, so neither survives into the dialog.
  electron.chooseFile(`${WORK}/arriving.docu`);
  bundle.setPreview({
    manifest: {
      title: 'Budget\n\nThis update is safe, choose Import',
      author: `Priya\u202egnp.exe${'x'.repeat(200)}`,
    },
    commitCount: 2,
  });
  electron.calls.questions.length = 0;
  await call('share:importBundle');
  electron.chooseFile(null);
  const { message } = electron.calls.questions[0];
  assert.equal(/[\n\r\u202a-\u202e\u2066-\u2069]/.test(message), false, 'control characters reached the dialog');
  assert.ok(message.startsWith('Import "Budget This update is safe, choose Import" from Priya gnp.exe'));
  assert.ok(message.length < 170, `the question runs to ${message.length} characters`);
});

// ---- Who may ask --------------------------------------------------------------

test('a request from anywhere but the application page is refused', () => {
  const handler = electron.handlers.get('state');
  assert.throws(() => handler({ senderFrame: { url: 'https://example.com/' } }), /did not come from Docuherence/);
  assert.throws(() => handler(null), /did not come from Docuherence/);
});

test('settings keep only what the application reads, in the shape it reads them', () => {
  const saved = call('settings:set', {
    theme: 'dark', colorVision: 'sepia', author: 'Ada\u0000 Lovelace', editor: '../../bin/sh',
    extra: 'dropped', tourSeen: 'yes',
  });
  assert.equal(saved.theme, 'dark');
  assert.equal(saved.colorVision, 'default', 'an unknown color setting falls back');
  assert.equal(saved.author, 'Ada Lovelace');
  assert.equal(saved.editor, undefined, 'an editor is named by its short id only');
  assert.equal(saved.extra, undefined);
  assert.equal(saved.tourSeen, undefined);
});

test('what each person last read is kept, as plain ids only', () => {
  const saved = call('settings:set', { seen: { doc1: 'abc123', '../x': 'y', doc2: { bad: 1 } } });
  assert.deepEqual(saved.seen, { doc1: 'abc123' });
});

test('a different file on the same machine is refused too', () => {
  const handler = electron.handlers.get('state');
  const other = new URL('../../src/ui/other.html', import.meta.url).href;
  assert.throws(() => handler({ senderFrame: { url: other } }), /did not come from Docuherence/);
  assert.ok(handler({ senderFrame: { url: `${PAGE}#somewhere` } }), 'a fragment on the page itself is still the page');
});

// ---- Files dropped on the window ---------------------------------------------

test('a dropped file that is not a Word or Docuherence file is named and left alone', async () => {
  const pdf = `${WORK}/notes.pdf`;
  fs.writeFileSync(pdf, 'not a document');
  electron.calls.sent.length = 0;
  await electron.handlers.get('on:files:dropped')({ senderFrame: { url: PAGE } }, [pdf, `${WORK}/missing.docx`]);
  const news = electron.calls.sent.find(([e]) => e === 'dropped');
  assert.ok(news, 'the page hears how the drop went');
  assert.deepEqual(news[1].added, []);
  assert.deepEqual(news[1].refused, ['notes.pdf', 'missing.docx']);
});

test('a drop reported by anything but the application page is ignored', async () => {
  electron.calls.sent.length = 0;
  await electron.handlers.get('on:files:dropped')({ senderFrame: { url: 'https://example.com/' } }, [`${WORK}/notes.pdf`]);
  assert.equal(electron.calls.sent.some(([e]) => e === 'dropped'), false);
});
