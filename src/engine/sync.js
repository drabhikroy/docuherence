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
import { isPractice } from './practice.js';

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
  // Practice documents are for this person alone. Sharing one would drop an
  // invented colleague's work into real colleagues' Docuherence.
  if (isPractice(store.meta())) return null;
  const refs = store.refs();
  const stamp = sha256(Buffer.from(JSON.stringify(refs.branches))).slice(0, 10);
  const name = bundleName(docId, cfg.author, stamp);
  const out = path.join(cfg.syncFolder, name);
  if (fs.existsSync(out)) return null;
  // Write the new bundle before clearing the older ones, so a failed export
  // never leaves this person with nothing published.
  exportBundle(workspace, docId, out, { author: cfg.author });
  const mine = `${docId}.${(cfg.author || 'me').toLowerCase().replace(/[^\w-]+/g, '-')}.`;
  for (const f of fs.readdirSync(cfg.syncFolder)) {
    if (f !== name && f.startsWith(mine) && f.endsWith('.docu')) {
      try { fs.rmSync(path.join(cfg.syncFolder, f)); } catch {}
    }
  }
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
    // Identify bundles by name, size and modification time rather than by
    // hashing their contents, which would mean reading the whole folder on
    // every pass. A bundle re-read because a sync client touched its
    // timestamp imports nothing new, so false positives are harmless.
    let key;
    try {
      const st = fs.statSync(full);
      key = `${f}:${st.size}:${Math.round(st.mtimeMs)}`;
    } catch {
      continue;
    }
    if (seen.has(key)) continue;
    try {
      results.push(importBundle(workspace, full));
      seen.add(key);
    } catch (err) {
      // A file that could not be read at all, because it was locked or had
      // just been moved, is tried again on the next pass. A file that was read
      // and refused would be refused again, so it is remembered and left alone
      // until its size or time changes, as a partly copied bundle's will once
      // the copy finishes. Retrying a refusal would read the same file, whole,
      // every few seconds for as long as it sat in the folder.
      const unreadable = typeof err?.code === 'string' && err.code.startsWith('E');
      if (!unreadable) seen.add(key);
    }
  }
  cfg.importedBundles = [...seen].slice(-500);
  workspace.setConfig(cfg);
  return results;
}

// Records the working file as a version, publishes it, and announces it. The
// watcher calls this once a burst of save events has settled. It is separate
// from the watcher so the recording can be exercised without waiting on file
// system events, whose timing differs between operating systems.
export function recordSave(workspace, docId, { author, message, onVersion } = {}) {
  const c = workspace.commitWorkingFile(docId, { author, message });
  if (c) {
    // Push in its own try, so an unreachable collaboration folder cannot
    // prevent onVersion from announcing a version that was recorded.
    try { pushToSyncFolder(workspace, docId); } catch {}
    if (onVersion) onVersion(c);
  }
  return c;
}

// Watches a working copy and records a version shortly after the editor
// saves. Editors write through temporary files, so events arrive in bursts;
// the wait lets them settle, and the fingerprint check inside
// commitWorkingFile discards saves that change nothing. message is the text
// recorded on each version. It is passed in because which editor is in use is
// a setting of this machine, not something the engine knows; left out,
// commitWorkingFile uses its own default.
export function watchWorkingFile(workspace, docId, { author, message, onVersion, delay = 900 } = {}) {
  // Watch the file that was actually handed to the editor, which the working
  // record names. A name worked out afresh can point somewhere else, and saves
  // to the real file would then go unrecorded.
  const p = workspace.readWorkingMeta(docId)?.file
    || workspace.workingPath(docId, workspace.store(docId).refs().head);
  let timer = null;
  let watcher;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        recordSave(workspace, docId, { author, message, onVersion });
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
// open in an editor, its watcher refreshes one small JSON file every ten
// seconds; everyone else's pull reads them and ignores anything stale. The
// effect is the "someone is editing" awareness of hosted tools, carried by
// a folder.

// Three missed heartbeats at the ten second tempo, so a closed laptop stops
// looking busy within about half a minute.
const PRESENCE_FRESH_MS = 35000;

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
      const full = path.join(cfg.syncFolder, f);
      // A heartbeat is a few dozen bytes. Anything much larger was not written
      // by this program and is not read.
      if (fs.statSync(full).size > 4096) continue;
      const p = JSON.parse(fs.readFileSync(full, 'utf8'));
      if (p && p.author && p.docId && now - p.ts < PRESENCE_FRESH_MS) out.push(p);
    } catch {}
  }
  return out;
}
