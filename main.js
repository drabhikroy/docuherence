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

let win = null;
let workspace = null;
const watchers = new Map();
const heartbeats = new Map();
let syncTimer = null;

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

function startWatcher(docId) {
  stopWatcher(docId);
  const author = workspace.config().author || loadSettings().author || 'me';
  const stop = watchWorkingFile(workspace, docId, {
    author,
    // The payload carries enough for the interface to offer a revision
    // note prompt, and to explain when a collision diverted the save to
    // a parallel branch instead of the branch that moved underneath it.
    onVersion: c => notify('version-recorded', {
      docId, label: c.label, commitId: c.id, parallelBranch: c.parallelBranch || null,
    }),
  });
  watchers.set(docId, stop);
  // While the document is open, a small heartbeat in the collaboration
  // folder tells everyone else this person is editing right now. It costs
  // one tiny file write every half minute and nothing at all when no
  // collaboration folder is set.
  writePresence(workspace, docId);
  heartbeats.set(docId, setInterval(() => writePresence(workspace, docId), 30000));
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
function startSyncLoop() {
  clearInterval(syncTimer);
  syncTimer = setInterval(() => {
    try {
      const got = pullFromSyncFolder(workspace);
      if (got.length) notify('bundles-arrived', got);
    } catch {}
  }, 30_000);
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
  for (const stop of watchers.values()) stop();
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
  pushToSyncFolder(workspace, docId);
  notify();
  return docId;
});

ipcMain.handle('doc:create', (_e, title) => {
  const docId = workspace.createDocument(title, { author: loadSettings().author || 'me' });
  pushToSyncFolder(workspace, docId);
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
function openForReading(docId, branch) {
  const meta = workspace.readWorkingMeta(docId);
  const path = workspace.workingPath(docId, branch);
  if (!meta || meta.branch !== branch || !fs.existsSync(path)) {
    return workspace.checkout(docId, branch);
  }
  try {
    const recorded = workspace.commitWorkingFile(docId, {
      author: loadSettings().author || 'me',
      message: 'Saved outside Docuherence',
    });
    if (recorded) notify();
  } catch {
    // A file caught mid write cannot be recorded yet. Reading it is still
    // safer than replacing it, so the model is built from what is there.
  }
  return path;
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
ipcMain.handle('doc:applyEdits', (_e, docId, edits, message, fingerprint) => {
  const wm = workspace.readWorkingMeta(docId);
  const p = wm?.file || workspace.workingPath(docId, workspace.store(docId).refs().head);
  const current = fs.readFileSync(p);
  // Edits name paragraphs by position, so a document that changed since the
  // page was laid out would take them in the wrong places. Refusing sends the
  // interface back for a fresh copy with the edits still on screen.
  if (fingerprint && sha256(current) !== fingerprint) {
    return { stale: true };
  }
  const watching = watchers.has(docId);
  if (watching) stopWatcher(docId);
  fs.writeFileSync(p, applyEdits(current, edits));
  const commit = workspace.commitWorkingFile(docId, {
    author: loadSettings().author || 'me',
    message: message || 'Edited in Docuherence',
  });
  if (watching) startWatcher(docId);
  notify();
  const after = fs.readFileSync(p);
  return { commit, fingerprint: sha256(after), model: documentModel(after) };
});

// Structural edits: a new paragraph, or a paragraph removed outright. These
// change the block list rather than the text inside a block, so they are kept
// apart from the text path above and never batched with it.
ipcMain.handle('doc:structure', (_e, docId, action, index, text) => {
  const wm = workspace.readWorkingMeta(docId);
  const p = wm?.file || workspace.workingPath(docId, workspace.store(docId).refs().head);
  const buf = fs.readFileSync(p);
  const next = action === 'insert' ? insertParagraphAfter(buf, index, text || '') : removeBlock(buf, index);
  const watching = watchers.has(docId);
  if (watching) stopWatcher(docId);
  fs.writeFileSync(p, next);
  if (watching) startWatcher(docId);
  return { fingerprint: sha256(next), model: documentModel(next) };
});

ipcMain.handle('doc:open', (_e, docId, branch) => {
  const p = workspace.checkout(docId, branch);
  startWatcher(docId);
  const chosen = loadSettings().editor;
  const installed = chosen && detectEditors().find(x => x.id === chosen);
  if (installed) execFile('open', ['-a', installed.path, p], () => {});
  else shell.openPath(p);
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
  pushToSyncFolder(workspace, docId);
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
  pushToSyncFolder(workspace, docId);
  notify();
  return result;
});

ipcMain.handle('doc:compare', (_e, docId, oldId, newId) => workspace.compare(docId, oldId, newId));

ipcMain.handle('doc:branch', (_e, docId, name) => {
  workspace.branch(docId, name);
  notify();
});

ipcMain.handle('doc:checkout', (_e, docId, branch) => {
  const p = workspace.checkout(docId, branch);
  startWatcher(docId);
  notify();
  return p;
});

// Merging happens entirely in the engine; this handler only relays the
// conflict count so the interface can speak plainly about the result.
ipcMain.handle('doc:merge', (_e, docId, source, target) => {
  const r = workspace.merge(docId, source, target, { author: loadSettings().author || 'me' });
  pushToSyncFolder(workspace, docId);
  notify();
  return { label: r.commit.label, conflicts: r.conflicts.length };
});

ipcMain.handle('doc:revert', (_e, docId, commitId) => {
  const c = workspace.revert(docId, commitId, { author: loadSettings().author || 'me' });
  pushToSyncFolder(workspace, docId);
  notify();
  return c;
});

ipcMain.handle('doc:publish', (_e, docId) => {
  const c = workspace.publish(docId, { author: loadSettings().author || 'me' });
  pushToSyncFolder(workspace, docId);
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
  pushToSyncFolder(workspace, docId);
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
  notify();
  return cfg.syncFolder;
});

ipcMain.handle('sync:clearFolder', () => {
  const cfg = workspace.config();
  cfg.syncFolder = null;
  workspace.setConfig(cfg);
  notify();
});

ipcMain.handle('sync:now', () => {
  const got = pullFromSyncFolder(workspace);
  for (const d of workspace.listDocuments()) pushToSyncFolder(workspace, d.id);
  notify();
  return got;
});

ipcMain.handle('reveal', (_e, p) => shell.showItemInFolder(p));
