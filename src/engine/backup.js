// backup.js
// One file holding every document with its whole history, and the way back
// from it. A backup is a zip of ordinary Docuherence document files, one per
// document, beside a short manifest. Restoring reads each through the same
// checks a document file from a collaborator goes through, so a damaged or
// tampered backup cannot write anything a document file could not, and
// restoring over documents already here only ever adds what is missing.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { exportBundle, importBundle } from './bundle.js';

const FORMAT = 'docuherence-backup-1';
const ENTRY = /^documents\/[A-Za-z0-9_-]{1,64}\.docu$/;
// A backup holds document files that are each checked on their own, so this
// only turns away a file that is plainly not a backup of a person's writing.
const MAX_BACKUP_BYTES = 8 * 1024 * 1024 * 1024;
const MAX_DOCUMENT_FILE_BYTES = 1024 * 1024 * 1024;

function scratch() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'docuherence-'));
}

export function writeBackup(workspace, outPath, { author } = {}) {
  const dir = scratch();
  try {
    const zip = new AdmZip();
    const docs = workspace.listDocuments();
    for (const d of docs) {
      const file = path.join(dir, `${d.id}.docu`);
      exportBundle(workspace, d.id, file, { author });
      zip.addLocalFile(file, 'documents');
    }
    zip.addFile('manifest.json', Buffer.from(JSON.stringify({
      format: FORMAT, created: Date.now(), documents: docs.length,
    }, null, 1)));
    zip.writeZip(outPath);
    return { documents: docs.length };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Restores what a backup holds. Each document file is unpacked to a private
// folder and imported on its own, so one damaged document is reported and
// the rest still come back.
export function readBackup(workspace, backupPath) {
  if (fs.statSync(backupPath).size > MAX_BACKUP_BYTES) {
    throw new Error('This file is larger than any backup this program writes');
  }
  const zip = new AdmZip(backupPath);
  let manifest;
  try { manifest = JSON.parse(zip.readAsText('manifest.json')); } catch { manifest = null; }
  if (!manifest || manifest.format !== FORMAT) throw new Error('This file is not a Docuherence backup');
  const dir = scratch();
  const restored = [];
  const failed = [];
  try {
    for (const entry of zip.getEntries()) {
      if (entry.isDirectory || !ENTRY.test(entry.entryName)) continue;
      const file = path.join(dir, path.basename(entry.entryName));
      try {
        if (entry.header.size > MAX_DOCUMENT_FILE_BYTES) throw new Error('This document is larger than any this program accepts');
        fs.writeFileSync(file, entry.getData());
        const r = importBundle(workspace, file);
        restored.push({ docId: r.docId, title: r.title, added: r.commitsAdded, created: r.created });
      } catch (err) {
        failed.push({ name: path.basename(entry.entryName, '.docu'), reason: String(err.message || err) });
      } finally {
        fs.rmSync(file, { force: true });
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { restored, failed };
}
