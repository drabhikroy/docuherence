// main.js
// Electron main process. Owns the workspace on disk, the file watchers that
// turn Word saves into versions, and the background sync loop. The renderer
// never touches the file system directly; every capability crosses a narrow
// IPC surface defined here and exposed through preload.js. Privacy posture:
// no network access anywhere in the app, no telemetry, no accounts. The only
// bytes that leave this machine are bundle files the person moves themselves.

import { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } from 'electron';
// The menu is reached through the whole module rather than a named import, so
// an environment that provides no Menu, such as the test harness, still loads
// this file.
import * as electronApi from 'electron';
import path from 'node:path';
import { execFile } from 'node:child_process';
// Reached through the whole module, like Menu below, so a test harness that
// provides only execFile still loads this file.
import * as childProcess from 'node:child_process';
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
    // The file is unchanged if it matches either the recorded version or the
    // marked copy written when a colleague's work arrived. The marked copy
    // must be recognized here too: otherwise it looks like unsaved typing,
    // and later arrivals would refuse to update the file.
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
// labeled Restore this, which describes nothing the person is doing.
//
// Anything unrecorded is recorded before the pull rather than after. Recording
// afterward would write the person's older content as a child of the work that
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
    // Otherwise update the working file to the new head. Unless marking is
    // turned off in Settings, the changes since the previous head are marked
    // as tracked changes by their author, to accept or reject in the editor.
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
        // If marking fails for any reason, fall back to a plain checkout, so
        // the file still catches up.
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

// Word compatible editors that save .docx in place, which the version
// watcher depends on. Pages is deliberately absent: it converts documents to
// its own format on save instead of writing the .docx back.
//
// Each platform names editors differently: on macOS an application bundle in
// an Applications folder, on Windows a program under one of the install
// folders, and on Linux a command found on the PATH. Word has no Linux
// version, and WPS installs per user on Windows under a folder that changes
// with each release, so neither is looked for there; the system default
// still opens documents in either.
const EDITOR_CANDIDATES = [
  { id: 'word', name: 'Microsoft Word',
    darwin: ['Microsoft Word.app'],
    win32: ['Microsoft Office\\root\\Office16\\WINWORD.EXE', 'Microsoft Office\\Office16\\WINWORD.EXE'],
    linux: [] },
  { id: 'libreoffice', name: 'LibreOffice',
    darwin: ['LibreOffice.app'],
    win32: ['LibreOffice\\program\\soffice.exe'],
    linux: ['libreoffice', 'soffice'] },
  { id: 'onlyoffice', name: 'OnlyOffice',
    darwin: ['ONLYOFFICE.app', 'OnlyOffice.app'],
    win32: ['ONLYOFFICE\\DesktopEditors\\DesktopEditors.exe'],
    linux: ['onlyoffice-desktopeditors', 'desktopeditors'] },
  { id: 'wps', name: 'WPS Office',
    darwin: ['wpsoffice.app', 'WPS Office.app'],
    win32: [],
    linux: ['wps'] },
];

// The folders an editor may be installed under on this platform, or, on
// Linux, the folders on the PATH.
function editorRoots() {
  if (process.platform === 'darwin') {
    return ['/Applications', path.join(app.getPath('home'), 'Applications')];
  }
  if (process.platform === 'win32') {
    return [process.env.ProgramFiles, process.env['ProgramFiles(x86)'],
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')].filter(Boolean);
  }
  return (process.env.PATH || '').split(path.delimiter).filter(Boolean);
}

// Looks in the usual application folders for each candidate and reports
// what is actually installed, so Settings only offers real choices.
function detectEditors() {
  const roots = editorRoots();
  const found = [];
  for (const cand of EDITOR_CANDIDATES) {
    for (const a of cand[process.platform] || []) {
      const hit = roots.map(r => path.join(r, a)).find(p => fs.existsSync(p));
      if (hit) { found.push({ id: cand.id, name: cand.name, path: hit }); break; }
    }
  }
  return found;
}

// Opens a file in a chosen editor, and in the system default if that fails.
// macOS starts applications through open, which returns at once. Elsewhere
// the editor is started directly and left running on its own, so this
// process never waits on it or holds it open.
function launchEditor(editorPath, file) {
  if (process.platform === 'darwin') {
    execFile('open', ['-a', editorPath, file], (err) => { if (err) shell.openPath(file); });
    return;
  }
  try {
    const child = childProcess.spawn(editorPath, [file], { detached: true, stdio: 'ignore' });
    child.on('error', () => shell.openPath(file));
    child.unref();
  } catch {
    shell.openPath(file);
  }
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

// The message recorded on a version saved from an editor. Names the editor
// when one has been chosen and is installed. The message is read later by
// collaborators too, so it says "Saved in LibreOffice" rather than "Saved in
// your editor".
function savedInLabel() {
  const chosen = loadSettings().editor;
  const found = detectEditors().find(e => e.id === chosen);
  return found ? `Saved in ${found.name}` : 'Saved in an editor';
}

function startWatcher(docId) {
  stopWatcher(docId);
  const author = workspace.config().author || loadSettings().author || 'me';
  const stop = watchWorkingFile(workspace, docId, {
    author,
    message: savedInLabel(),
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
  // A heartbeat in the collaboration folder tells collaborators this person
  // is editing. There is no signal when an editor closes, so the heartbeat
  // follows the file instead: it stops once the file has been untouched for a
  // while and starts again when the file is written.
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

// ---- Menu, About, and license ----------------------------------------------
// Without a menu of its own, Electron shows its default one, whose Help items
// open Electron's website. Every item here either does something in this
// application or is one of the standard ones macOS provides, so the Edit
// commands and the keyboard shortcuts people expect keep working.

// The one web address this application ever opens. It is fixed here and
// never supplied by the page, so the lock on the window stays intact. GitHub
// sends this address to whichever release is newest.
const LATEST_RELEASE = 'https://github.com/drabhikroy/docuherence/releases/latest';

// Menu items that act on the page send their name to the window, which does
// what the matching button in the interface does.
function sendMenu(action) {
  return () => { if (win && !win.isDestroyed()) win.webContents.send('menu', action); };
}

function buildMenu() {
  const mac = process.platform === 'darwin';
  const help = {
    role: 'help',
    submenu: [
      { label: 'Docuherence Help', click: sendMenu('help') },
      { label: 'Show the Walkthrough', click: sendMenu('walkthrough') },
      { type: 'separator' },
      { label: 'License', click: sendMenu('license') },
      // On Windows and Linux there is no application menu, so About and
      // Latest Release live at the end of Help, where those systems keep them.
      ...(mac ? [] : [
        { label: 'Latest Release', click: () => shell.openExternal(LATEST_RELEASE) },
        { type: 'separator' },
        { role: 'about', label: 'About Docuherence' },
      ]),
    ],
  };
  const file = {
    label: 'File',
    submenu: [
      { label: 'New Document', accelerator: 'CmdOrCtrl+N', click: sendMenu('new') },
      { label: 'Add a Document\u2026', accelerator: 'CmdOrCtrl+O', click: sendMenu('add') },
      { label: 'Receive a Document\u2026', click: sendMenu('receive') },
      { type: 'separator' },
      // Settings sits in File off the Mac, where there is no application menu.
      ...(mac ? [] : [
        { label: 'Settings\u2026', accelerator: 'Ctrl+,', click: sendMenu('settings') },
        { type: 'separator' },
      ]),
      mac ? { role: 'close' } : { role: 'quit', label: process.platform === 'win32' ? 'Exit' : 'Quit' },
    ],
  };
  const template = [
    ...(mac ? [{
      label: 'Docuherence',
      submenu: [
        { role: 'about', label: 'About Docuherence' },
        { label: 'Latest Release', click: () => shell.openExternal(LATEST_RELEASE) },
        { type: 'separator' },
        { label: 'Settings\u2026', accelerator: 'CmdOrCtrl+,', click: sendMenu('settings') },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    }] : []),
    file,
    { role: 'editMenu' },
    {
      // No reload: reloading the page would throw away anything typed on it
      // and not yet saved.
      label: 'View',
      submenu: [
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    help,
  ];
  const { Menu } = electronApi;
  if (!Menu) return;
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));

  // The standard macOS About panel, kept to the icon, name, version and
  // copyright, the same as Chenoot's. The version comes from the build itself,
  // so it cannot disagree with what is running. The panel cannot hold a
  // working link, which is why Latest Release sits beneath it in the menu.
  app.setAboutPanelOptions({
    applicationName: 'Docuherence',
    applicationVersion: app.getVersion(),
    copyright: 'Copyright Abhik Roy',
  });
}

// The license travels inside the application, since PolyForm requires anyone
// who receives a copy to receive the terms with it. Read from the file rather
// than written into the interface, so the text shown is the text that governs.
function licenseText() {
  for (const name of ['LICENSE.md', 'LICENSE', 'LICENSE.txt']) {
    const p = path.join(__dirname, name);
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
  }
  return null;
}

ipcMain.handle('license:text', () => licenseText());

// A single window application. The background color is set before load
// to match the active theme, avoiding a white flash in dark mode.
function createWindow() {
  win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    // The inset title bar, with the window buttons over the sidebar, is a
    // Mac convention. Windows and Linux keep their own title bar.
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' } : {}),
    // A packaged Linux application has nowhere to carry its icon, so the
    // window is handed the copy staged beside this file. Without it the
    // taskbar shows Electron's default picture.
    ...(process.platform === 'linux' ? { icon: path.join(__dirname, 'icon.png') } : {}),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#17181c' : '#f7f6f2',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // The preload needs only Electron's own bridge, which a sandboxed
      // preload is given, so the page runs with the operating system's
      // process restrictions in force.
      sandbox: true,
      // No page this window shows is allowed to embed another.
      webviewTag: false,
    },
  });
  win.loadFile(path.join(__dirname, 'src', 'ui', 'index.html'));
}

// The window only ever shows this application's own page. The preload bridge
// stays attached if the window navigates, so any other page loaded here would
// inherit every capability the bridge offers, including reading and writing
// documents. The interface contains no links and makes no network requests,
// so nothing legitimate is lost by refusing all navigation and all new
// windows outright.
function lockToHome(contents) {
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.on('will-redirect', (event) => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// Applies the same lock to anything else that creates web contents, so a
// window or view added later cannot be forgotten.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
  lockToHome(contents);
});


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

// Windows groups taskbar buttons and pinned shortcuts by this identifier.
// Left unset, a packaged build is grouped as Electron rather than as itself.
if (process.platform === 'win32') app.setAppUserModelId('com.abhikroy.docu');

app.whenReady().then(() => {
  const wsDir = path.join(app.getPath('userData'), 'workspace');
  migrateFromEarlierNames(wsDir);
  workspace = new Workspace(wsDir);
  // A menu that fails to build must never stop the window from opening.
  try { buildMenu(); } catch {}
  // Docuherence needs no camera, microphone, location, notifications, or any
  // other permission a page can ask for, so every such request is refused
  // before anyone is asked.
  const ses = electronApi.session?.defaultSession;
  if (ses) {
    ses.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
    ses.setPermissionCheckHandler(() => false);
  }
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
  platform: process.platform,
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


// Returns the working file for a copy without discarding anything and
// without recording a version. If the working file already belongs to this
// copy it is reused as it is, since it may hold a save from the editor that
// has not been recorded yet. Otherwise the copy is checked out. Anything that
// replaces the working file calls protectUnsavedWork first.
function openForReading(docId, branch) {
  const meta = workspace.readWorkingMeta(docId);
  const path = workspace.workingPath(docId, branch);
  if (!meta || meta.branch !== branch || !meta.file || !fs.existsSync(meta.file)) {
    return workspace.checkout(docId, branch);
  }
  if (meta.file === path) return path;
  // A working file outside the document's own folder sits under a name that
  // any document with the same title could have written to. Anything unsaved
  // in it is recorded before the copy moves to its own folder, unless such a
  // document exists: then nobody can tell whose typing it holds, so it is left
  // on disk untouched rather than recorded into the wrong history. Asking only
  // which document points at the file now is not enough, since the first of
  // two to move away leaves the other looking like the sole owner.
  const plain = (t) => String(t || '').replace(/[^\w .-]/g, '_');
  const docs = workspace.listDocuments();
  const mine = plain(docs.find(d => d.id === docId)?.title);
  const shared = docs.some(d => d.id !== docId
    && (plain(d.title) === mine || workspace.readWorkingMeta(d.id)?.file === meta.file));
  if (!shared) protectUnsavedWork(docId);
  return workspace.checkout(docId, branch);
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
  // Write the page's text into the file so the editor can open it, but record
  // no version: the person has not saved yet.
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
  // The working file is opened as it stands, without checking out or
  // recording, since it may hold a save from the editor not yet recorded.
  const p = openForReading(docId, branch);
  startWatcher(docId);
  const chosen = loadSettings().editor;
  const installed = chosen && detectEditors().find(x => x.id === chosen);
  // A chosen editor that has since been moved or removed falls back to the
  // system default, so the person is never left waiting for a window.
  if (installed) launchEditor(installed.path, p);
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
  // Going to another version replaces the working file, so record any unsaved
  // work first.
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
    detail: 'Working copies stay on disk. This removes the tracked history only, and it cannot be undone.',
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

// Files this process has saved through its own dialogs, the only ones the
// page may ask to show in Finder.
const revealable = new Set();

ipcMain.handle('share:exportBundle', async (_e, docId, title) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Share this document as one file',
    defaultPath: `${title}.docu`,
  });
  if (r.canceled || !r.filePath) return null;
  const out = exportBundle(workspace, docId, r.filePath, { author: loadSettings().author || 'me' });
  revealable.add(path.resolve(out));
  return out;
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
  // Require a name before sharing. In the shared folder each person is
  // identified by their name, so two people without one would be treated as
  // the same person: each would skip the other's bundles as their own and
  // delete them as stale copies, and neither would receive anything.
  const name = (workspace.config().author || loadSettings().author || '').trim();
  if (!name) {
    await dialog.showMessageBox(win, {
      type: 'info',
      message: 'Add your name before you start sharing',
      detail: 'Your name is how your colleagues tell your work from theirs, and how '
        + 'Docuherence tells their files from yours in the shared folder. Open '
        + 'Settings, type your name, save, and then choose the folder again.',
      buttons: ['OK'],
    });
    return null;
  }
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

// Shows a file in Finder. The page asks for this only after sharing a
// document, so only a path this process wrote through a save dialog it
// showed is accepted, rather than any path the page cares to name.
ipcMain.handle('reveal', (_e, p) => {
  const target = path.resolve(String(p || ''));
  if (revealable.has(target)) shell.showItemInFolder(target);
});
