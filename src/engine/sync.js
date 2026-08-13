// sync.js
// Optional hands off collaboration through a shared folder. The person picks
// any folder that both collaborators can reach: a network drive, an iCloud
// or Dropbox folder, or a USB stick. Docuherence drops its own bundles there
// and picks up everyone else's. The folder is only a courier; the app never
// needs to know or care how the folder itself moves between machines, which
// keeps the privacy decision entirely in the user's hands.

import fs from 'node:fs';
import path from 'node:path';
import { sha256 } from './store.js';
import { exportBundle, importBundle } from './bundle.js';

function bundleName(docId, author, headStamp) {
  const a = (author || 'me').toLowerCase().replace(/[^\w-]+/g, '-');
  return `${docId}.${a}.${headStamp}.docu`;
}

// Publishes the current state of one document into the sync folder. Older
// bundles from the same author for the same document are replaced, so the
// folder never silts up.
export function pushToSyncFolder(workspace, docId) {
  const cfg = workspace.config();
  if (!cfg.syncFolder) return null;
  const store = workspace.store(docId);
  const refs = store.refs();
  const stamp = sha256(Buffer.from(JSON.stringify(refs.branches))).slice(0, 10);
  const name = bundleName(docId, cfg.author, stamp);
  const out = path.join(cfg.syncFolder, name);
  if (fs.existsSync(out)) return null;
  for (const f of fs.readdirSync(cfg.syncFolder)) {
    if (f.startsWith(`${docId}.${(cfg.author || 'me').toLowerCase().replace(/[^\w-]+/g, '-')}.`) && f.endsWith('.docu')) {
      fs.rmSync(path.join(cfg.syncFolder, f));
    }
  }
  exportBundle(workspace, docId, out, { author: cfg.author });
  return out;
}

// Imports every bundle in the sync folder that was not written by this
// machine and has not been seen before. Returns a report for the interface.
export function pullFromSyncFolder(workspace) {
  const cfg = workspace.config();
  if (!cfg.syncFolder || !fs.existsSync(cfg.syncFolder)) return [];
  const mine = (cfg.author || 'me').toLowerCase().replace(/[^\w-]+/g, '-');
  const seen = new Set(cfg.importedBundles || []);
  const results = [];
  for (const f of fs.readdirSync(cfg.syncFolder)) {
    if (!f.endsWith('.docu')) continue;
    const parts = f.split('.');
    if (parts.length >= 3 && parts[1] === mine) continue;
    const full = path.join(cfg.syncFolder, f);
    const key = f + ':' + sha256(fs.readFileSync(full)).slice(0, 12);
    if (seen.has(key)) continue;
    try {
      results.push(importBundle(workspace, full));
      seen.add(key);
    } catch {
      // A partially copied or foreign file in the folder is skipped, never
      // fatal; the next pull retries it once its hash changes.
    }
  }
  cfg.importedBundles = [...seen].slice(-500);
  workspace.setConfig(cfg);
  return results;
}

// Watches a working copy and records a version shortly after Word saves.
// Word writes through temp files, so events arrive in bursts; the debounce
// waits for the dust to settle and the hash check inside commitWorkingFile
// discards non changes.
export function watchWorkingFile(workspace, docId, { author, onVersion, delay = 900 } = {}) {
  const store = workspace.store(docId);
  const p = workspace.workingPath(docId, store.refs().head);
  let timer = null;
  let watcher;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        const c = workspace.commitWorkingFile(docId, { author });
        if (c) {
          pushToSyncFolder(workspace, docId);
          if (onVersion) onVersion(c);
        }
      } catch {
        // A save caught mid write fails validation; the next event retries.
      }
    }, delay);
  };
  const start = () => {
    try {
      watcher = fs.watch(p, { persistent: false }, () => {
        arm();
        // Some editors replace the file, which drops the watch; reattach.
        try { watcher.close(); } catch {}
        setTimeout(() => { try { start(); } catch {} }, 200);
      });
    } catch {}
  };
  start();
  return () => { clearTimeout(timer); try { watcher?.close(); } catch {} };
}

// ---- Presence ---------------------------------------------------------------
// Who is working on what, right now. With no server to ask, presence rides
// the collaboration folder as tiny heartbeat files: while a document is
// open in an editor, its watcher refreshes one small JSON file every half
// minute; everyone else's pull reads them and ignores anything stale. The
// effect is the "someone is editing" awareness of hosted tools, carried by
// a folder.

const PRESENCE_FRESH_MS = 95000;

function presenceName(cfg, docId) {
  const a = (cfg.author || 'me').toLowerCase().replace(/[^\w-]+/g, '-');
  return `presence.${docId}.${a}.json`;
}

// Writes or refreshes this person's heartbeat for one document. A no op
// without a collaboration folder, since there is no one to see it.
export function writePresence(workspace, docId, action = 'editing') {
  const cfg = workspace.config();
  if (!cfg.syncFolder || !fs.existsSync(cfg.syncFolder)) return false;
  const body = JSON.stringify({
    docId, author: cfg.author || 'me', action, ts: Date.now(),
  });
  fs.writeFileSync(path.join(cfg.syncFolder, presenceName(cfg, docId)), body);
  return true;
}

// Removes this person's heartbeat, called when the watcher stops or the
// application quits, so no ghost presence lingers longer than staleness.
export function clearPresence(workspace, docId) {
  const cfg = workspace.config();
  if (!cfg.syncFolder) return;
  try { fs.unlinkSync(path.join(cfg.syncFolder, presenceName(cfg, docId))); } catch {}
}

// Reads everyone else's fresh heartbeats. Stale files (a crashed machine, a
// closed laptop) age out rather than sticking, and unreadable files are
// simply skipped; the folder is shared space and treated gently.
export function readPresence(workspace) {
  const cfg = workspace.config();
  if (!cfg.syncFolder || !fs.existsSync(cfg.syncFolder)) return [];
  const me = (cfg.author || 'me').toLowerCase().replace(/[^\w-]+/g, '-');
  const now = Date.now();
  const out = [];
  for (const f of fs.readdirSync(cfg.syncFolder)) {
    if (!f.startsWith('presence.') || !f.endsWith('.json')) continue;
    if (f.endsWith(`.${me}.json`)) continue;
    try {
      const p = JSON.parse(fs.readFileSync(path.join(cfg.syncFolder, f), 'utf8'));
      if (p && p.author && p.docId && now - p.ts < PRESENCE_FRESH_MS) out.push(p);
    } catch {}
  }
  return out;
}
