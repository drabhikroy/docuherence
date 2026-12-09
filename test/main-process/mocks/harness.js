// Stand-ins for Electron and the engine, so the real main process can be
// exercised in plain Node.
//
// The interface tests mock the bridge and never reach the main process, so
// everything here exists to let main.js itself be the file under test.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const WORK = path.join(os.tmpdir(), 'docuherence-main-process-test');
export const WORKING_FILE = path.join(WORK, 'doc1.docx');

export function resetWorkspaceFile() {
  fs.mkdirSync(WORK, { recursive: true });
  fs.writeFileSync(WORKING_FILE, 'a document');
}

// ---- Electron ---------------------------------------------------------------

export const electron = (() => {
  const calls = { setPath: [], sent: [], questions: [] };
  // The file an open dialog hands back. None by default, as if the person
  // pressed Cancel; a test that needs a file chosen sets one.
  let chosenFile = null;
  const handlers = new Map();
  const appEvents = new Map();
  let userData = path.join(WORK, 'userdata');

  const app = {
    getPath: (k) => (k === 'userData' ? userData : os.homedir()),
    setPath: (k, v) => { calls.setPath.push([k, v]); if (k === 'userData') userData = v; },
    getVersion: () => '0.0.0-test',
    whenReady: () => Promise.resolve(),
    on: (e, fn) => { appEvents.set(e, fn); },
    quit: () => {},
    // Called only on Windows, where the suite also runs in CI.
    setAppUserModelId: () => {},
  };

  class BrowserWindow {
    constructor() { this.webContents = { send: (e, p) => calls.sent.push([e, p]) }; }
    isDestroyed() { return false; }
    loadFile() {}
    static getAllWindows() { return [1]; }
  }

  return {
    calls, handlers, appEvents, app, BrowserWindow,
    chooseFile: (file) => { chosenFile = file; },
    // Listeners that answer nothing, such as files dropped on the window, are
    // kept apart from handlers under their own names.
    ipcMain: { handle: (name, fn) => handlers.set(name, fn), on: (name, fn) => handlers.set(`on:${name}`, fn) },
    dialog: {
      showOpenDialog: async () => (chosenFile
        ? { canceled: false, filePaths: [chosenFile] } : { canceled: true }),
      showSaveDialog: async () => ({ canceled: true }),
      showMessageBox: async (_win, options) => { calls.questions.push(options); return { response: 0 }; },
    },
    shell: { openPath: () => {}, showItemInFolder: () => {} },
    nativeTheme: { shouldUseDarkColors: false },
  };
})();

// ---- The collaboration folder ----------------------------------------------

export const sync = (() => {
  const log = { pushes: [], pulls: 0, presenceWrites: [], presenceClears: [] };
  const watchers = [];
  let pushFails = false;
  let arriving = null;
  const order = [];

  return {
    log, watchers, order,
    setPushFails: (v) => { pushFails = v; },
    // What a pull should bring: null for nothing, or the commit the branch
    // moves to, standing in for a colleague's work arriving.
    setArriving: (v) => { arriving = v; },
    module: {
      pushToSyncFolder(_ws, docId) {
        if (pushFails) throw new Error('collaboration folder unreachable');
        log.pushes.push(docId);
      },
      pullFromSyncFolder() {
        log.pulls += 1;
        order.push('pull');
        if (arriving) { repo.setHead(arriving); return [{ title: 'A document', from: 'A colleague' }]; }
        return [];
      },
      watchWorkingFile(_ws, docId, opts) { watchers.push({ docId, opts }); return () => {}; },
      writePresence(_ws, docId) { log.presenceWrites.push(docId); },
      clearPresence(_ws, docId) { log.presenceClears.push(docId); },
      readPresence() { return []; },
    },
  };
})();

// ---- The workspace ----------------------------------------------------------

export const repo = (() => {
  const log = { checkouts: [], commits: [] };
  let meta = { branch: 'main', file: WORKING_FILE };
  let head = { main: 'c1' };
  let dirty = false;
  let pendingWork = null;
  // A second document, present only when a test asks for one, whose working
  // record names the given file. Stands in for two documents that were given
  // the same working file by builds that named those files by title alone.
  let otherClaim = null;

  const fileHash = () =>
    crypto.createHash('sha256').update(fs.readFileSync(WORKING_FILE)).digest('hex');

  class Workspace {
    constructor(dir) { this.dir = dir; }
    config() { return { author: '' }; }
    setConfig() {}
    listDocuments() {
      return [{ id: 'doc1', title: 'A document' },
        ...(otherClaim ? [{ id: 'doc2', title: 'A document' }] : [])];
    }
    readWorkingMeta(docId) {
      return docId === 'doc2' ? { branch: 'main', file: otherClaim } : meta;
    }
    workingPath() { return WORKING_FILE; }
    checkout(docId, branch) {
      log.checkouts.push([docId, branch]);
      sync.order.push('checkout');
      return WORKING_FILE;
    }
    commitWorkingFile(docId, opts) {
      log.commits.push([docId, opts.message]);
      sync.order.push('commit');
      // The real workspace returns nothing when the file matches what was
      // already recorded, which is the ordinary case on a quiet pass.
      return pendingWork ? { id: pendingWork, label: 'Version 2' } : null;
    }
    store() {
      return {
        refs: () => ({ head: 'main', branches: { ...head } }),
        // The recorded blob either matches the file on disk or does not, which
        // is how the main process decides whether work is sitting unsaved.
        commits: () => ({ [head.main]: { blob: dirty ? 'a-different-hash' : fileHash() } }),
        extras: () => ({}), meta: () => ({}),
      };
    }
  }

  return {
    log, Workspace,
    setWorkingMeta: (m) => { meta = m; },
    setHead: (id) => { head = { main: id }; },
    setDirty: (v) => { dirty = v; },
    setPendingWork: (v) => { pendingWork = v; },
    setOtherClaim: (file) => { otherClaim = file; },
  };
})();

// ---- The rest of the engine, which these tests do not exercise --------------

export const store = {
  sha256: (b) => crypto.createHash('sha256').update(b).digest('hex'),
};

export const edit = {
  documentModel: () => ({ blocks: [] }),
  applyEdits: (buf) => buf,
  insertParagraphAfter: (buf) => Buffer.concat([Buffer.from(buf), Buffer.from('+')]),
  removeBlock: (buf) => Buffer.from(String(buf).slice(0, -1)),
};

// What the next bundle chosen for import claims about itself.
let preview = { manifest: {}, commitCount: 0 };

export const bundle = {
  exportBundle: () => null,
  importBundle: () => null,
  inspectBundle: () => preview,
  setPreview: (p) => { preview = p; },
};
