// selftest.js
// The check anyone can run to confirm Docuherence works on their computer.
// It plays out a short story between two people, Ada and Ben, each with a
// workspace of their own in a private scratch folder: Ada brings a document
// in, saves, sends it to Ben, both write, they disagree once, Ada decides,
// and the safety tools are tried one by one. Every step runs the same code
// the application runs and compares the outcome with an answer written down
// here in advance, word for word, so a pass means the result is exactly right
// rather than merely present. Nothing outside the scratch folder is read or
// written, and the folder is removed afterward.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { makeDocx, readDocx } from './docx.js';
import { Workspace } from './repo.js';
import { exportBundle, importBundle } from './bundle.js';
import { writeBackup, readBackup } from './backup.js';
import { settleChanges, pendingChanges } from './settle.js';

const texts = (buf) => readDocx(buf).blocks.map(b => b.text);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const show = (x) => JSON.stringify(x);

function head(ws, docId) {
  const store = ws.store(docId);
  const refs = store.refs();
  const id = refs.branches[refs.head];
  return { ...store.commits()[id], id };
}

function headText(ws, docId) {
  return texts(ws.store(docId).getObject(head(ws, docId).blob));
}

// Writes new text into a person's working file and keeps it, as a save in
// Word would.
function save(ws, docId, paragraphs, author) {
  const branch = ws.store(docId).refs().head;
  // A document that arrived from someone has no working file until it is
  // opened, just as in the application.
  if (!fs.existsSync(ws.workingPath(docId, branch))) ws.checkout(docId, branch);
  fs.writeFileSync(ws.workingPath(docId, branch), makeDocx(paragraphs));
  return ws.commitWorkingFile(docId, { author, message: 'Saved' });
}

// The story, one step at a time. Each step says in plain words what it shows,
// and returns nothing when the outcome matches or a sentence naming what was
// expected and what came back.
const STEPS = [
  {
    // The file is copied in, never moved or rewritten, so the original must
    // still read exactly as it did.
    id: 'add', title: 'Bringing in a Word file keeps its first version',
    run(t) {
      const file = path.join(t.dir, 'Spring plan.docx');
      fs.writeFileSync(file, makeDocx(t.start));
      t.docId = t.ada.addDocument(file, { author: 'Ada' });
      const versions = Object.keys(t.ada.store(t.docId).commits()).length;
      if (versions !== 1) return `expected 1 version, found ${versions}`;
      if (!same(headText(t.ada, t.docId), t.start)) return `expected ${show(t.start)}, read ${show(headText(t.ada, t.docId))}`;
      if (!same(texts(fs.readFileSync(file)), t.start)) return 'the original file was changed';
    },
  },
  {
    // A save with no change in it would only clutter the history, so it
    // must be recognized and skipped.
    id: 'save', title: 'Every save is kept, and a save that changes nothing is not kept twice',
    run(t) {
      t.v2 = save(t.ada, t.docId, t.adaFirst, 'Ada');
      const again = t.ada.commitWorkingFile(t.docId, { author: 'Ada', message: 'Saved' });
      const versions = Object.keys(t.ada.store(t.docId).commits()).length;
      if (versions !== 2) return `expected 2 versions, found ${versions}`;
      if (again) return 'an identical save was kept as a new version';
    },
  },
  {
    // Ada changed one word in one paragraph. A correct comparison finds that
    // one paragraph and, inside it, exactly the word that went and the word
    // that came, nothing more.
    id: 'compare', title: 'Comparing two versions finds exactly the words that changed',
    run(t) {
      const r = t.ada.compare(t.docId, t.v2.parents[0], t.v2.id);
      const changed = r.rows.filter(x => x.type !== 'same');
      if (changed.length !== 1 || changed[0].type !== 'edited') return `expected one edited paragraph, found ${show(changed.map(x => x.type))}`;
      const added = changed[0].segments.filter(s => s.op === 'ins').map(s => s.text).join('').trim();
      const removed = changed[0].segments.filter(s => s.op === 'del').map(s => s.text).join('').trim();
      if (added !== 'Tuesdays.' || removed !== 'Mondays.') return `expected Mondays. replaced by Tuesdays., found ${show({ removed, added })}`;
    },
  },
  {
    // Each version is matched by its stored content and its author, so a
    // version that arrived altered or under another name would not match.
    id: 'send', title: 'A document sent to someone arrives whole, with every version and name',
    run(t) {
      const file = path.join(t.dir, 'to-ben.docu');
      exportBundle(t.ada, t.docId, file, { author: 'Ada' });
      const r = importBundle(t.ben, file);
      if (r.docId !== t.docId) return 'the document arrived under a different identity';
      const sent = Object.values(t.ada.store(t.docId).commits()).map(c => `${c.author}:${c.blob}`).sort();
      const got = Object.values(t.ben.store(t.docId).commits()).map(c => `${c.author}:${c.blob}`).sort();
      if (!same(sent, got)) return `expected ${sent.length} versions with their authors, found ${got.length}`;
      if (!same(headText(t.ben, t.docId), t.adaFirst)) return 'the text Ben received differs from what Ada sent';
    },
  },
  {
    // Ada changed the title and Ben the budget, different paragraphs, so the
    // answer is both changes together with no disagreement.
    id: 'combine', title: 'Two people changing different paragraphs combine with nothing lost',
    run(t) {
      save(t.ben, t.docId, t.benFirst, 'Ben');
      const file = path.join(t.dir, 'to-ada.docu');
      exportBundle(t.ben, t.docId, file, { author: 'Ben' });
      save(t.ada, t.docId, t.adaSecond, 'Ada');
      const r = importBundle(t.ada, file);
      const theirs = r.branch || Object.keys(t.ada.store(t.docId).refs().branches).find(b => b !== 'main');
      if (!theirs) return "Ben's work did not arrive as a copy of its own";
      const m = t.ada.merge(t.docId, theirs, 'main', { author: 'Ada' });
      if (m.conflicts.length) return `expected no disagreement, found ${m.conflicts.length}`;
      if (!same(headText(t.ada, t.docId), t.combined)) return `expected ${show(t.combined)}, read ${show(headText(t.ada, t.docId))}`;
      t.benBranch = theirs;
    },
  },
  {
    // Ben first catches up with Ada, so the only difference left between
    // them is the meeting day each one then chose. Exactly one disagreement
    // is the right answer; none or two would both be wrong.
    id: 'disagree', title: 'Two people changing the same words are both kept for a decision',
    run(t) {
      const ben = [...t.combined]; ben[1] = 'We meet on Wednesdays.';
      const ada = [...t.combined]; ada[1] = 'We meet on Thursdays.';
      importBundle(t.ben, (() => {
        const f = path.join(t.dir, 'catch-up.docu');
        exportBundle(t.ada, t.docId, f, { author: 'Ada' });
        return f;
      })());
      const benCopy = Object.keys(t.ben.store(t.docId).refs().branches).find(b => b !== 'main' && !b.includes('@'));
      if (benCopy) t.ben.merge(t.docId, benCopy, 'main', { author: 'Ben' });
      save(t.ben, t.docId, ben, 'Ben');
      const f = path.join(t.dir, 'ben-again.docu');
      exportBundle(t.ben, t.docId, f, { author: 'Ben' });
      save(t.ada, t.docId, ada, 'Ada');
      const r = importBundle(t.ada, f);
      const theirs = r.branch || t.benBranch;
      const m = t.ada.merge(t.docId, theirs, 'main', { author: 'Ada' });
      if (m.conflicts.length !== 1) return `expected exactly 1 disagreement, found ${m.conflicts.length}`;
      t.pending = t.ada.pendingChanges(t.docId);
      if (t.pending.length !== 1 || !t.pending[0].settleable) return 'the disagreement is not offered for a decision';
      t.benWords = ben; t.adaWords = ada;
    },
  },
  {
    // Both choices are tried: keeping Ada's reading on a scratch copy, then
    // using Ben's for real, and each must give that person's words exactly.
    id: 'decide', title: 'Deciding gives exactly the reading chosen, as Word would',
    run(t) {
      const buf = t.ada.store(t.docId).getObject(head(t.ada, t.docId).blob);
      const keepAda = texts(settleChanges(buf, { [t.pending[0].id]: 'reject' }));
      if (!same(keepAda, t.adaWords)) return `keeping Ada's words gave ${show(keepAda)}`;
      t.ada.settle(t.docId, { [t.pending[0].id]: 'accept' }, { author: 'Ada' });
      if (!same(headText(t.ada, t.docId), t.benWords)) return `using Ben's words gave ${show(headText(t.ada, t.docId))}`;
      if (t.ada.pendingChanges(t.docId).length) return 'a change is still waiting after it was decided';
    },
  },
  {
    // Ada wrote the title, Ben the meeting day (his reading was chosen) and
    // the budget, so those are the three names in order.
    id: 'who', title: 'Who wrote this names the right person for every paragraph',
    run(t) {
      const got = t.ada.whoWrote(t.docId).map(c => c && c.author);
      const want = ['Ada', 'Ben', 'Ben'];
      if (!same(got, want)) return `expected ${show(want)}, found ${show(got)}`;
    },
  },
  {
    // Ada's Tuesday wording comes back for the meeting day and nothing else
    // moves.
    id: 'bring', title: 'One paragraph can be brought back without touching the rest',
    run(t) {
      t.ada.bringBack(t.docId, t.v2.id, { type: 'edited', a: 1, b: 1 }, { author: 'Ada' });
      const want = [...t.benWords]; want[1] = t.adaFirst[1];
      if (!same(headText(t.ada, t.docId), want)) return `expected ${show(want)}, read ${show(headText(t.ada, t.docId))}`;
    },
  },
  {
    // A report is only right if Word's two buttons lead back to the two
    // versions it was made from.
    id: 'report', title: 'A change report opens in Word with every change marked',
    run(t) {
      const newer = head(t.ada, t.docId);
      const buf = t.ada.changeReport(t.docId, t.v2.id, newer.id);
      if (!buf) return 'no report was made';
      const store = t.ada.store(t.docId);
      const all = (choice) => texts(settleChanges(buf,
        Object.fromEntries(pendingChanges(buf).map(g => [g.id, choice]))) || buf);
      if (!same(all('accept'), texts(store.getObject(newer.blob)))) return 'accepting every change does not give the newer version';
      if (!same(all('reject'), texts(store.getObject(t.ada.store(t.docId).commits()[t.v2.id].blob)))) return 'rejecting every change does not give the older version';
    },
  },
  {
    // Removing then bringing back must return every version, not a copy of
    // the latest one.
    id: 'remove', title: 'A removed document can be brought back whole',
    run(t) {
      const before = Object.keys(t.ada.store(t.docId).commits()).length;
      t.ada.removeDocument(t.docId);
      if (t.ada.listDocuments().length !== 0) return 'the document is still listed after removing it';
      if (t.ada.listRemoved().length !== 1) return 'the document is not in Recently removed';
      t.ada.restoreRemoved(t.docId);
      const after = Object.keys(t.ada.store(t.docId).commits()).length;
      if (after !== before) return `expected ${before} versions back, found ${after}`;
    },
  },
  {
    // Restored into an empty workspace, the same versions must come back
    // with the same text.
    id: 'backup', title: 'A backup restores every document and every version',
    run(t) {
      const file = path.join(t.dir, 'all.docubackup');
      writeBackup(t.ada, file, { author: 'Ada' });
      t.fresh = new Workspace(path.join(t.dir, 'fresh'));
      const r = readBackup(t.fresh, file);
      if (r.failed.length || r.restored.length !== 1) return `restored ${r.restored.length}, failed ${r.failed.length}`;
      const want = Object.keys(t.ada.store(t.docId).commits()).sort();
      const got = Object.keys(t.fresh.store(t.docId).commits()).sort();
      if (!same(want, got)) return `expected ${want.length} versions, found ${got.length}`;
      if (!same(headText(t.fresh, t.docId), headText(t.ada, t.docId))) return 'the restored text differs';
    },
  },
  {
    // A check that only ever says all is well proves nothing, so the content
    // of one version is damaged on purpose and must be found.
    id: 'verify', title: 'Check my history notices damage and says where it is',
    run(t) {
      const clean = t.fresh.verify();
      if (clean.problems.length) return `a healthy history reported ${clean.problems.length} problems`;
      const store = t.fresh.store(t.docId);
      const blob = head(t.fresh, t.docId).blob;
      fs.writeFileSync(store.objectPath(blob), 'damaged on purpose');
      const hurt = t.fresh.verify();
      if (!hurt.problems.some(p => p.what === 'damaged' && p.title === 'Spring plan')) return 'deliberate damage was not found';
    },
  },
  {
    // A genuine file with one name changed to reach the inner workings of
    // an object must be refused outright.
    id: 'refuse', title: 'A file that has been tampered with is refused',
    run(t) {
      const good = path.join(t.dir, 'to-ben.docu');
      const zip = new AdmZip(good);
      const manifest = JSON.parse(zip.readAsText('manifest.json'));
      Object.defineProperty(manifest.branches, '__proto__', { value: Object.values(manifest.branches)[0], enumerable: true });
      zip.updateFile('manifest.json', Buffer.from(JSON.stringify(manifest)));
      const bad = path.join(t.dir, 'tampered.docu');
      zip.writeZip(bad);
      try {
        importBundle(new Workspace(path.join(t.dir, 'other')), bad);
      } catch {
        return undefined;
      }
      return 'the tampered file was accepted';
    },
  },
];

export const SELF_TEST_STEPS = STEPS.map(s => ({ id: s.id, title: s.title }));

// Runs every step in order and reports each. A step that fails stops the
// story, since later steps build on earlier ones, and those after it are
// reported as not reached rather than as failures of their own.
export function runSelfTest({ onStep = () => {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'docuherence-check-'));
  const t = {
    dir,
    ada: new Workspace(path.join(dir, 'ada')),
    ben: new Workspace(path.join(dir, 'ben')),
    start: ['Plan for the spring term', 'We meet on Mondays.', 'The budget is 500.'],
    adaFirst: ['Plan for the spring term', 'We meet on Tuesdays.', 'The budget is 500.'],
    benFirst: ['Plan for the spring term', 'We meet on Tuesdays.', 'The budget is 650.'],
    adaSecond: ['Plan for the summer term', 'We meet on Tuesdays.', 'The budget is 500.'],
    combined: ['Plan for the summer term', 'We meet on Tuesdays.', 'The budget is 650.'],
  };
  const started = Date.now();
  const results = [];
  let stopped = false;
  try {
    for (const step of STEPS) {
      let result;
      if (stopped) {
        result = { id: step.id, title: step.title, status: 'skipped' };
      } else {
        try {
          const problem = step.run(t);
          result = problem
            ? { id: step.id, title: step.title, status: 'failed', detail: problem }
            : { id: step.id, title: step.title, status: 'passed' };
        } catch (err) {
          result = { id: step.id, title: step.title, status: 'failed', detail: String(err && err.message || err) };
        }
        if (result.status === 'failed') stopped = true;
      }
      results.push(result);
      onStep(result);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return {
    passed: results.every(r => r.status === 'passed'),
    results,
    ms: Date.now() - started,
    platform: `${process.platform} ${process.arch}`,
    node: process.versions.node,
    electron: process.versions.electron || null,
  };
}

// The result as plain text, for a person to keep or send to whoever helps
// them.
export function selfTestReport(outcome, version = '') {
  const lines = [
    `Docuherence ${version} self check`,
    `When: ${new Date().toISOString()}`,
    `Computer: ${outcome.platform}${outcome.electron ? `, Electron ${outcome.electron}` : ''}, Node ${outcome.node}`,
    `Result: ${outcome.passed ? 'everything works as intended' : 'something did not work as intended'}`,
    '',
  ];
  for (const r of outcome.results) {
    const mark = r.status === 'passed' ? 'PASS' : r.status === 'failed' ? 'FAIL' : 'NOT REACHED';
    lines.push(`${mark}  ${r.title}${r.detail ? `\n      ${r.detail}` : ''}`);
  }
  lines.push('', `Finished in ${outcome.ms} ms.`);
  if (Array.isArray(outcome.drive) && outcome.drive.length) {
    lines.push('', 'Test drive with Jerry');
    const word = { passed: 'PASS', failed: 'FAIL', untried: 'NOT TRIED', waiting: 'NOT YET' };
    for (const c of outcome.drive) lines.push(`${word[c.status] || 'NOT YET'}  ${c.title}${c.detail ? `\n      ${c.detail}` : ''}`);
  }
  return lines.join('\n');
}
