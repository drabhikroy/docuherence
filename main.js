// main.js
// Electron main process. Owns the workspace on disk, the file watchers that
// turn Word saves into versions, and the background sync loop. The renderer
// never touches the file system directly; every capability crosses a narrow
// IPC surface defined here and exposed through preload.js. Privacy posture:
// no network access anywhere in the app, no telemetry, no accounts. The only
// bytes that leave this machine are bundle files the person moves themselves.

import { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } from 'electron';
import path from 'node:path';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Workspace } from './src/engine/repo.js';
import { sha256 } from './src/engine/store.js';

import { documentModel, applyEdits, insertParagraphAfter, removeBlock } from './src/engine/edit.js';
import { exportBundle, importBundle, inspectBundle } from './src/engine/bundle.js';
import { pushToSyncFolder, pullFromSyncFolder, watchWorkingFile, writePresence, clearPresence, readPresence } from './src/engine/sync.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// A second instance can be pointed at a folder of its own, which is what makes
// it possible to sit two collaborators on one machine and watch them meet in a
// shared folder. The variable is unset in ordinary use, so nothing about the
// application changes. It has to run before the application is ready for
// Electron to honor it.
if (process.env.DOCUHERENCE_HOME) app.setPath('userData', process.env.DOCUHERENCE_HOME);

let win = null;
let workspace = null;
const watchers = new Map();
const heartbeats = new Map();
// Documents holding work the collaboration folder has not seen yet. A push can
// fail because the folder sits on a network drive or a removable disk that is
// not there at the moment, and the work must not be forgotten when it does.
const unpushed = new Set();
let syncTimer = null;
let folderWatcher = null;
let folderTimer = null;
// Who was editing at the last look, so a repaint happens only when that set
// changes rather than on every pass.
let presenceSignature = '';

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

// Settings live beside the workspace as one small JSON file. Reading
// tolerates absence and corruption by falling back to defaults, so a
// damaged file never blocks launch.
function loadSettings() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); }
  catch { return { theme: 'system', colorVision: 'default', author: '' }; }
}

function saveSettings(s) {
  fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 1));
}

// Tells the renderer that documents or versions changed so it can repaint.
// Push based updates keep the interface honest about system status without
// the renderer polling.
// Pushes a lightweight event to the window. The renderer holds no cache
// worth protecting; it re-pulls state on every signal, which keeps the
// two sides simple and impossible to desynchronize.
function notify(event = 'state-changed', payload = null) {
  if (win && !win.isDestroyed()) win.webContents.send(event, payload);
}

// Whether the file on disk differs from the version last recorded from it,
// meaning the person has work in hand that they have not saved.
function hasUnsavedWork(docId) {
  try {
    const store = workspace.store(docId);
    const refs = store.refs();
    const head = refs.branches[refs.head];
    const recorded = store.commits()[head];
    if (!recorded) return false;
    const wm = workspace.readWorkingMeta(docId);
    const p = wm?.file || workspace.workingPath(docId, refs.head);
    if (!fs.existsSync(p)) return false;
    const onDisk = sha256(fs.readFileSync(p));
    // The recorded version, or the marked reading of it this application
    // wrote when a colleague's work arrived. Both are this program's doing,
    // not the person's.
    //
    // Leaving out the second was a real fault and a quiet one. The marked
    // file does not match the version it came from, so every later pull read
    // it as work the person had typed and never saved, and refused to touch
    // it. Their colleague's next version, and the one after that, arrived in
    // the history and never reached the document. Nothing failed, nothing was
    // reported, and the page simply stopped keeping up.
    return onDisk !== recorded.blob && onDisk !== wm?.marked;
  } catch {
    return false;
  }
}

// The commit a document's current branch points at. Used to notice that a pull
// moved the timeline forward.
function headCommitId(docId) {
  try {
    const refs = workspace.store(docId).refs();
    return refs.branches[refs.head] || null;
  } catch {
    return null;
  }
}

// Pulls, and then brings each working copy up to date with whatever arrived.
//
// Importing a bundle moved the branch forward but left the file on disk alone,
// so the new work showed in the timeline while the document a person actually
// opened was still the old one. The only way forward was to press a button
// labelled Restore this, which describes nothing the person is doing.
//
// Anything unrecorded is recorded before the pull rather than after. Recording
// afterwards would write the person's older content as a child of the work that
// just arrived, which loses the arriving work in everything but name.
function pullAndCatchUp() {
  if (!workspace) return { got: [], caughtUp: [] };
  const before = new Map();
  const unsaved = new Set();
  for (const d of workspace.listDocuments()) {
    // Noted rather than recorded. Work sitting unsaved in the file is the
    // person's business until they save it, and recording it here turned every
    // page edit into a version within fifteen seconds. What it is needed for is
    // knowing which documents must not be replaced by what arrives.
    if (hasUnsavedWork(d.id)) unsaved.add(d.id);
    before.set(d.id, headCommitId(d.id));
  }

  const got = pullFromSyncFolder(workspace);

  const caughtUp = [];
  for (const d of workspace.listDocuments()) {
    const after = headCommitId(d.id);
    if (!after || after === before.get(d.id)) continue;
    // Replacing a file that holds work the person never saved would destroy it,
    // so the arriving version waits in the history and the file is left alone.
    if (unsaved.has(d.id)) continue;
    // Otherwise the file they open follows the timeline without being asked,
    // carrying the arriving changes marked as a review: struck through and
    // underlined under the name of whoever made them, to accept or reject in
    // the editor exactly as with any tracked change. The version before it
    // arrived is what those marks are measured against, so the person sees
    // what moved rather than a document that quietly became different.
    try {
      const branch = workspace.store(d.id).refs().head;
      const was = before.get(d.id);
      // Marking is the default and can be turned off in Settings. Off, the
      // document reads as the colleague left it, and the interface still says
      // who changed what; the choice is between reviewing their words in the
      // document and reading them as written.
      const marking = was && loadSettings().markArrivals !== false;
      let marked = false;
      if (marking) {
        // Marking is a courtesy laid on top of catching up, and it must never
        // cost the person the catching up itself. Anything that goes wrong
        // while marking leaves them with the colleague's work unmarked, which
        // is the outcome they would have had anyway, rather than with a file
        // still showing the version before it arrived.
        try {
          workspace.checkoutShowingChanges(d.id, branch, was);
          marked = true;
        } catch {}
      }
      if (!marked) workspace.checkout(d.id, branch);
      caughtUp.push({ docId: d.id, title: d.title });
    } catch {}
  }
  return { got, caughtUp };
}

// Offers one document to the collaboration folder, remembering it for the next
// pass if the folder cannot be reached. Pushing directly from a handler meant a
// missing folder threw out of that handler and took the work with it.
function pushSafely(docId) {
  if (!workspace) return;
  try {
    pushToSyncFolder(workspace, docId);
    unpushed.delete(docId);
  } catch {
    unpushed.add(docId);
  }
}

// One watcher per open document. Word replaces the file on save rather
// than writing in place, so the engine watcher re-attaches after each
// replacement and debounces the burst of events a single save produces.

// Word compatible editors on macOS that save .docx in place, which the
// version watcher depends on. Pages is deliberately absent: it converts
// documents to its own format on save instead of writing the .docx back.
const EDITOR_CANDIDATES = [
  { id: 'word', name: 'Microsoft Word', apps: ['Microsoft Word.app'] },
  { id: 'libreoffice', name: 'LibreOffice', apps: ['LibreOffice.app'] },
  { id: 'onlyoffice', name: 'OnlyOffice', apps: ['ONLYOFFICE.app', 'OnlyOffice.app'] },
  { id: 'wps', name: 'WPS Office', apps: ['wpsoffice.app', 'WPS Office.app'] },
];

// Looks in the usual application folders for each candidate and reports
// what is actually installed, so Settings only offers real choices.
function detectEditors() {
  const roots = ['/Applications', path.join(app.getPath('home'), 'Applications')];
  const found = [];
  for (const cand of EDITOR_CANDIDATES) {
    for (const a of cand.apps) {
      const hit = roots.map(r => path.join(r, a)).find(p => fs.existsSync(p));
      if (hit) { found.push({ id: cand.id, name: cand.name, path: hit }); break; }
    }
  }
  return found;
}

// How long a working file may sit untouched before this person stops being
// described as editing it. Long enough to cover thinking and reading, short
// enough that a document left open overnight does not keep a colleague waiting.
const EDITING_IDLE_MS = 5 * 60 * 1000;

// When the working file was last written, or null when there is none to read.
function lastTouched(docId) {
  try {
    const wm = workspace.readWorkingMeta(docId);
    const p = wm?.file || workspace.workingPath(docId, workspace.store(docId).refs().head);
    return fs.statSync(p).mtimeMs;
  } catch {
    return null;
  }
}

function startWatcher(docId) {
  stopWatcher(docId);
  const author = workspace.config().author || loadSettings().author || 'me';
  const stop = watchWorkingFile(workspace, docId, {
    author,
    // The payload carries enough for the interface to offer a revision
    // note prompt, and to explain when a collision diverted the save to
    // a parallel branch instead of the branch that moved underneath it.
    onVersion: c => {
      // The engine watcher pushes after it commits, but it does that inside the
      // same try as this callback, so a push that fails leaves the version
      // recorded and unannounced. Pushing again here is free when the first one
      // worked, and marks the document for retry when it did not.
      pushSafely(docId);
      notify('version-recorded', {
        docId, label: c.label, commitId: c.id, parallelBranch: c.parallelBranch || null,
      });
    },
  });
  watchers.set(docId, stop);
  // A heartbeat in the collaboration folder tells everyone else this person is
  // editing right now.
  //
  // Nothing tells this application that an editor was closed, and watchers are
  // only stopped when the application quits, so a document opened once went on
  // announcing an editor at work for the rest of the session, and every further
  // document added another. Editing right now has to mean something, so the
  // heartbeat follows the file: it stops when the file has sat untouched, and
  // starts again the moment it is written.
  writePresence(workspace, docId);
  let announcing = true;
  heartbeats.set(docId, setInterval(() => {
    const touched = lastTouched(docId);
    const busy = touched !== null && Date.now() - touched < EDITING_IDLE_MS;
    if (busy) {
      writePresence(workspace, docId);
      announcing = true;
    } else if (announcing) {
      clearPresence(workspace, docId);
      announcing = false;
    }
  }, 10_000));
}

function stopWatcher(docId) {
  const stop = watchers.get(docId);
  if (stop) { stop(); watchers.delete(docId); }
  const beat = heartbeats.get(docId);
  if (beat) { clearInterval(beat); heartbeats.delete(docId); }
  if (workspace) clearPresence(workspace, docId);
}

// The sync loop checks the shared folder twice a minute. Pull before push so
// a fresh import is visible before this machine's state goes out.
// The collaboration folder is polled rather than watched: network drives
// and cloud folders deliver change events unreliably, and a 30 second
// pull is prompt enough for document work while staying cheap.
// Whether the set of people currently editing has changed since the last look.
// Repainting only on a real change keeps a faster loop from redrawing the
// screen under someone who is typing.
function presenceChanged() {
  try {
    const sig = readPresence(workspace)
      .map(p => `${p.author}:${p.docId}:${p.action}`).sort().join('|');
    if (sig === presenceSignature) return false;
    presenceSignature = sig;
    return true;
  } catch {
    return false;
  }
}

function syncPass() {
  try {
    const { got, caughtUp } = pullAndCatchUp();
    if (got.length) notify('bundles-arrived', got);
    if (caughtUp.length) notify();
  } catch {}
  if (presenceChanged()) notify();
  for (const docId of [...unpushed]) pushSafely(docId);
}

// Waiting on the timer alone meant up to half a minute before a colleague's
// save showed. The folder itself is watched, so an arriving bundle is usually
// seen within a second, with a short settle so a file still being copied is not
// read half written. The timer stays as a safety net, because network mounts
// and some sync clients never emit an event at all.
function watchSyncFolder() {
  try { folderWatcher?.close(); } catch {}
  folderWatcher = null;
  const dir = workspace?.config().syncFolder;
  if (!dir || !fs.existsSync(dir)) return;
  try {
    folderWatcher = fs.watch(dir, { persistent: false }, (_event, name) => {
      // Presence heartbeats land in this folder every ten seconds, including
      // this machine's own, and they are not work arriving. Only a bundle is.
      if (name && !String(name).endsWith('.docu')) return;
      clearTimeout(folderTimer);
      folderTimer = setTimeout(syncPass, 400);
    });
  } catch {}
}

function startSyncLoop() {
  clearInterval(syncTimer);
  watchSyncFolder();
  syncTimer = setInterval(() => {
    syncPass();
  }, 15_000);
}

// A single window application. The background color is set before load
// to match the active theme, avoiding a white flash in dark mode.
function createWindow() {
  win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#17181c' : '#f7f6f2',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  win.loadFile(path.join(__dirname, 'src', 'ui', 'index.html'));
}


// Earlier builds of this application shipped under former names, each with
// its own data folder. Work recorded there is still this person's work; the
// first run under the current name carries it forward wholesale (documents,
// versions, settings), leaving the originals untouched as a safety copy.
function migrateFromEarlierNames(wsDir) {
  try {
    if (fs.existsSync(wsDir) && fs.readdirSync(wsDir).length > 0) return;
    const support = path.dirname(app.getPath('userData'));
    for (const oldName of ['Tributary', 'Tracepaper', 'Everdraft', 'Folio', 'Palimpsest']) {
      const oldWs = path.join(support, oldName, 'workspace');
      if (fs.existsSync(oldWs) && fs.readdirSync(oldWs).length > 0) {
        fs.cpSync(oldWs, wsDir, { recursive: true });
        const oldSettings = path.join(support, oldName, 'settings.json');
        if (fs.existsSync(oldSettings) && !fs.existsSync(settingsPath())) {
          fs.copyFileSync(oldSettings, settingsPath());
        }
        return;
      }
    }
  } catch {
    // A failed migration must never block launch; the person simply starts
    // fresh and the old folder remains intact for manual recovery.
  }
}

app.whenReady().then(() => {
  const wsDir = path.join(app.getPath('userData'), 'workspace');
  migrateFromEarlierNames(wsDir);
  workspace = new Workspace(wsDir);
  createWindow();
  startSyncLoop();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('before-quit', () => {
  for (const docId of [...watchers.keys()]) stopWatcher(docId);
});

app.on('window-all-closed', () => {
  // Stopping the watcher alone left the heartbeat interval running and the
  // presence file in place, so someone who closed the window went on telling
  // everyone else they were editing. On macOS the process stays alive here, so
  // that claim persisted until quit.
  for (const docId of [...watchers.keys()]) stopWatcher(docId);
  if (process.platform !== 'darwin') app.quit();
});

// ---- IPC surface -----------------------------------------------------------

ipcMain.handle('state', () => ({
  documents: workspace.listDocuments(),
  config: workspace.config(),
  settings: loadSettings(),
  // Documents with a live file watcher are open in Word right now; the
  // interface shows these with an editing indicator, the local echo of
  // Simul's "In Progress" flag.
  watching: [...watchers.keys()],
  // The running version, so the interface never has to carry a copy of it.
  version: app.getVersion(),
  // Collaborators' fresh heartbeats from the collaboration folder: who is
  // editing which document at this moment.
  activity: workspace ? readPresence(workspace) : [],
}));

ipcMain.handle('settings:set', (_e, s) => {
  saveSettings(s);
  const cfg = workspace.config();
  cfg.author = s.author || cfg.author;
  workspace.setConfig(cfg);
  return loadSettings();
});

// Registering an existing document: pick a .docx, copy it into the
// working folder, and record version one. The original file on disk is
// never touched again.
ipcMain.handle('doc:addDialog', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Track a Word document',
    filters: [{ name: 'Word documents', extensions: ['docx'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const docId = workspace.addDocument(r.filePaths[0], { author: loadSettings().author || 'me' });
  pushSafely(docId);
  notify();
  return docId;
});

ipcMain.handle('doc:create', (_e, title) => {
  const docId = workspace.createDocument(title, { author: loadSettings().author || 'me' });
  pushSafely(docId);
  notify();
  return docId;
});

// Opens the working copy in the editor the person chose in Settings, or in
// whatever the system considers the default for .docx files. Either way the
// watcher records every save the same.


// Returns the working file for a copy, without ever discarding work.
//
// Checking out overwrites the working file with the last recorded version,
// which is right when switching copies and wrong the rest of the time: a save
// made in Word and not yet recorded, whether because the watcher is still
// inside its debounce or because the application was restarted while the
// document sat open, lives only in that file. So the working file is reused
// when it already belongs to the copy being read, and anything it holds that
// has not been recorded is recorded first rather than thrown away.
// Reading never records. Only two things in this application record a version:
// the watcher, when the person saves in their editor, and Save as a version on
// the page. Reading used to record as well, to keep a later checkout from
// destroying an unsaved save, and that protection now lives where the
// destruction would happen instead.
function openForReading(docId, branch) {
  const meta = workspace.readWorkingMeta(docId);
  const path = workspace.workingPath(docId, branch);
  if (!meta || meta.branch !== branch || !fs.existsSync(path)) {
    return workspace.checkout(docId, branch);
  }
  return path;
}

// Called before anything that replaces the working file. Work the person never
// saved is recorded first, so switching copies, going back to a version, or
// combining can never throw it away. This is the only place other than the
// watcher and the page that records on the person's behalf, and it does so only
// to keep something that would otherwise be lost.
function protectUnsavedWork(docId) {
  if (!hasUnsavedWork(docId)) return null;
  try {
    const c = workspace.commitWorkingFile(docId, {
      author: loadSettings().author || 'me',
      message: 'Saved outside Docuherence',
    });
    if (c) {
      pushSafely(docId);
      notify('version-recorded', {
        docId, label: c.label, commitId: c.id, parallelBranch: c.parallelBranch || null,
      });
    }
    return c;
  } catch {
    return null;
  }
}

// ---- Editing inside the application ----------------------------------------
// The document canvas reads and writes the same working file an external
// editor uses, so an edit made here travels the identical path a save from
// Word travels: the watcher notices, the collision check runs, and a version
// is recorded. Nothing about versioning has to know where the edit came from.

// Reads the working file for the copy in view. Checking out first means the
// canvas always shows the version the person believes they are editing.
ipcMain.handle('doc:model', (_e, docId, branch) => {
  const p = openForReading(docId, branch);
  const buf = fs.readFileSync(p);
  // The fingerprint travels with the model and comes back with any edit, so
  // a save cannot be written against a document that has moved underneath it.
  return { path: p, fingerprint: sha256(buf), model: documentModel(buf) };
});

// Writes a batch of paragraph edits and records the result as a version. The
// watcher is stopped for the write itself so the file change does not also
// arrive through the file system and record the same save twice.
ipcMain.handle('doc:applyEdits', (_e, docId, edits, message, fingerprint, record = true) => {
  const wm = workspace.readWorkingMeta(docId);
  const p = wm?.file || workspace.workingPath(docId, workspace.store(docId).refs().head);
  const current = fs.readFileSync(p);
  // Edits name paragraphs by position, so a document that changed since the
  // page was laid out would take them in the wrong places. Refusing sends the
  // interface back for a fresh copy with the edits still on screen.
  if (fingerprint && sha256(current) !== fingerprint) {
    // The page is behind the file. Handing back the current model and its
    // fingerprint lets the page catch up by itself rather than asking the
    // person to do something about it.
    return { stale: true, fingerprint: sha256(current), model: documentModel(current) };
  }
  const watching = watchers.has(docId);
  if (watching) stopWatcher(docId);
  fs.writeFileSync(p, applyEdits(current, edits));
  // Handing the work to an editor is not the same as saving it. The text has to
  // reach the file for the editor to open it, but the person has not saved
  // anything yet, so no version is recorded and nobody is told.
  const commit = record ? workspace.commitWorkingFile(docId, {
    author: loadSettings().author || 'me',
    message: message || 'Edited in Docuherence',
  }) : null;
  if (watching) startWatcher(docId);
  if (record) pushSafely(docId);
  notify();
  const after = fs.readFileSync(p);
  return { commit, fingerprint: sha256(after), model: documentModel(after) };
});

// Structural edits: a new paragraph, or a paragraph removed outright. These
// change the block list rather than the text inside a block, so they are kept
// apart from the text path above and never batched with it.
ipcMain.handle('doc:structure', (_e, docId, action, index, text, fingerprint) => {
  const wm = workspace.readWorkingMeta(docId);
  const p = wm?.file || workspace.workingPath(docId, workspace.store(docId).refs().head);
  const buf = fs.readFileSync(p);
  // Inserting and removing name a block by position exactly as text edits name
  // a paragraph by position, so the same guard belongs here: a document that
  // moved since the page was laid out would take the change in the wrong place.
  if (fingerprint && sha256(buf) !== fingerprint) {
    return { stale: true };
  }
  const next = action === 'insert' ? insertParagraphAfter(buf, index, text || '') : removeBlock(buf, index);
  const watching = watchers.has(docId);
  if (watching) stopWatcher(docId);
  fs.writeFileSync(p, next);
  if (watching) startWatcher(docId);
  return { fingerprint: sha256(next), model: documentModel(next) };
});

ipcMain.handle('doc:open', (_e, docId, branch) => {
  // Checking out here overwrote the working file with the last recorded
  // version, which discarded a save made in an editor and not yet recorded.
  // Nothing is recorded on the way out either: whatever is in the file is what
  // the editor should open, saved or not.
  const p = openForReading(docId, branch);
  startWatcher(docId);
  const chosen = loadSettings().editor;
  const installed = chosen && detectEditors().find(x => x.id === chosen);
  if (installed) {
    execFile('open', ['-a', installed.path, p], (err) => {
      // A chosen editor that has been moved or removed failed in silence, and
      // the person was left looking at a window that never opened.
      if (err) shell.openPath(p);
    });
  } else {
    shell.openPath(p);
  }
  return p;
});

ipcMain.handle('editors:list', () => detectEditors());

// The detail payload for one document: metadata, branch heads, every
// commit, and the extras that travel with it. The renderer derives the
// per branch timeline itself by walking first parents.
ipcMain.handle('doc:versions', (_e, docId) => {
  const store = workspace.store(docId);
  const refs = store.refs();
  const commits = store.commits();
  return {
    head: refs.head,
    branches: Object.fromEntries(Object.entries(refs.branches)),
    commits: Object.entries(commits)
      .map(([id, c]) => ({ id, ...c }))
      .sort((a, b) => a.ts - b.ts),
    extras: store.extras(),
    meta: store.meta(),
  };
});

ipcMain.handle('doc:importVersion', async (_e, docId) => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Import a new version',
    filters: [{ name: 'Word documents', extensions: ['docx'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const c = workspace.importVersion(docId, r.filePaths[0], { author: loadSettings().author || 'me' });
  pushSafely(docId);
  notify();
  return c;
});

// Writes or rewrites the note on a version, the release message shown on
// its timeline card.
// Builds the sample document, a complete self contained playground with
// versions, a milestone, tasks, a discussion, and a collaborator branch, so
// everything can be tried alone before any real document is at stake.
ipcMain.handle('doc:createDemo', () => {
  const docId = workspace.createDemoDocument();
  notify();
  return docId;
});

ipcMain.handle('doc:describeVersion', (_e, docId, commitId, message) => {
  workspace.describeVersion(docId, commitId, message);
  notify();
  return true;
});

// The external review round trip: the returned file lands on a review
// branch grown from the exact version that was sent out.
ipcMain.handle('doc:importReturned', async (_e, docId, fromCommitId) => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Import the returned copy',
    filters: [{ name: 'Word documents', extensions: ['docx'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const from = path.basename(r.filePaths[0], '.docx').slice(0, 40);
  const result = workspace.importReturnedCopy(docId, r.filePaths[0], {
    fromCommitId, from, author: loadSettings().author || 'me',
  });
  pushSafely(docId);
  notify();
  return result;
});

ipcMain.handle('doc:compare', (_e, docId, oldId, newId) => workspace.compare(docId, oldId, newId));

ipcMain.handle('doc:branch', (_e, docId, name) => {
  workspace.branch(docId, name);
  notify();
});

ipcMain.handle('doc:checkout', (_e, docId, branch) => {
  // Switching copies replaces the file, so anything unsaved is kept first.
  protectUnsavedWork(docId);
  const p = workspace.checkout(docId, branch);
  startWatcher(docId);
  notify();
  return p;
});

// Merging happens entirely in the engine; this handler only relays the
// conflict count so the interface can speak plainly about the result.
ipcMain.handle('doc:merge', (_e, docId, source, target) => {
  protectUnsavedWork(docId);
  const r = workspace.merge(docId, source, target, { author: loadSettings().author || 'me' });
  pushSafely(docId);
  notify();
  return { label: r.commit.label, conflicts: r.conflicts.length };
});

ipcMain.handle('doc:revert', (_e, docId, commitId) => {
  // Going to another version replaces the file, so anything unsaved is kept
  // first. Without this, using a colleague's newer version quietly discarded
  // whatever the person had in hand.
  protectUnsavedWork(docId);
  const c = workspace.revert(docId, commitId, { author: loadSettings().author || 'me' });
  pushSafely(docId);
  notify();
  return c;
});

ipcMain.handle('doc:publish', (_e, docId) => {
  const c = workspace.publish(docId, { author: loadSettings().author || 'me' });
  pushSafely(docId);
  notify();
  return c;
});

ipcMain.handle('doc:nameVersion', (_e, docId, commitId, name) => {
  workspace.nameVersion(docId, commitId, name);
  notify();
});

ipcMain.handle('doc:rename', (_e, docId, title) => { workspace.rename(docId, title); notify(); });
ipcMain.handle('doc:archive', (_e, docId, on) => { workspace.archive(docId, on); notify(); });
ipcMain.handle('doc:collection', (_e, docId, name) => { workspace.setCollection(docId, name); notify(); });

// The one destructive action in the application, so it alone asks the
// operating system for a native confirmation dialog before proceeding.
ipcMain.handle('doc:delete', async (_e, docId, title) => {
  const r = await dialog.showMessageBox(win, {
    type: 'warning',
    message: `Delete "${title}" and its whole history?`,
    detail: 'Working copies in Word stay on disk. This removes the tracked history only, and it cannot be undone.',
    buttons: ['Cancel', 'Delete history'],
    defaultId: 0,
    cancelId: 0,
  });
  if (r.response !== 1) return false;
  stopWatcher(docId);
  workspace.deleteDocument(docId);
  notify();
  return true;
});

ipcMain.handle('doc:exportVersion', async (_e, docId, commitId, label, title) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Save a copy of this version',
    defaultPath: `${title} ${label}.docx`,
  });
  if (r.canceled || !r.filePath) return null;
  return workspace.exportVersion(docId, commitId, r.filePath);
});

ipcMain.handle('task:add', (_e, docId, task) => { const t = workspace.addTask(docId, task); notify(); return t; });
ipcMain.handle('task:done', (_e, docId, taskId, done) => { workspace.setTaskDone(docId, taskId, done); notify(); });
ipcMain.handle('comment:add', (_e, docId, c) => {
  const out = workspace.addComment(docId, { ...c, author: loadSettings().author || 'me' });
  pushSafely(docId);
  notify();
  return out;
});

ipcMain.handle('share:exportBundle', async (_e, docId, title) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Share this document as one file',
    defaultPath: `${title}.docu`,
  });
  if (r.canceled || !r.filePath) return null;
  return exportBundle(workspace, docId, r.filePath, { author: loadSettings().author || 'me' });
});

// Receiving a bundle is a two step act: inspect first, show the person
// who sent it and what it holds, and only import after they agree.
ipcMain.handle('share:importBundle', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Receive a document',
    filters: [{ name: 'Docuherence document files', extensions: ['docu'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const preview = inspectBundle(r.filePaths[0]);
  const ok = await dialog.showMessageBox(win, {
    type: 'question',
    message: `Import "${preview.manifest.title}" from ${preview.manifest.author}?`,
    detail: `${preview.commitCount} version${preview.commitCount === 1 ? '' : 's'}. Their branches arrive beside yours; nothing of yours is changed.`,
    buttons: ['Cancel', 'Import'],
    defaultId: 1,
    cancelId: 0,
  });
  if (ok.response !== 1) return null;
  const res = importBundle(workspace, r.filePaths[0]);
  notify();
  return res;
});

// Choosing a collaboration folder immediately pushes current heads and
// pulls anything waiting, so both sides converge without a second step.
ipcMain.handle('sync:setFolder', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose a shared folder for collaboration',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const cfg = workspace.config();
  cfg.syncFolder = r.filePaths[0];
  workspace.setConfig(cfg);
  watchSyncFolder();
  notify();
  return cfg.syncFolder;
});

ipcMain.handle('sync:clearFolder', () => {
  const cfg = workspace.config();
  cfg.syncFolder = null;
  workspace.setConfig(cfg);
  watchSyncFolder();
  notify();
});

ipcMain.handle('sync:now', () => {
  const { got } = pullAndCatchUp();
  for (const d of workspace.listDocuments()) pushSafely(d.id);
  notify();
  return got;
});

ipcMain.handle('reveal', (_e, p) => shell.showItemInFolder(p));
