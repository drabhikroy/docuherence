// testdrive.js
// The test drive: a practice document shared with an invented colleague,
// Jerry Garcia, who works on it alongside the person in real time. He keeps a
// workspace of his own, saves in his own copy, and sends his work across in
// the same .docu files real colleagues send, so every step travels the path
// real work travels. He watches what the person does and answers it: he
// changes the very line they changed, so they meet a real disagreement, and
// later loses a paragraph by mistake, so they can bring it back.
//
// Each step is also a check. The outcome is read back from what was stored
// and compared with what must be true of a correct result, so the person
// learns how Docuherence feels and whether it works on their computer in the
// same few minutes. Where the person takes a route the check cannot judge
// exactly, it says so instead of guessing.

import fs from 'node:fs';
import path from 'node:path';
import { makeDocx, readDocx } from './docx.js';
import { Workspace } from './repo.js';
import { exportBundle, importBundle } from './bundle.js';
import { pendingChanges, settleChanges } from './settle.js';
import { removeBlock } from './edit.js';

import { DRIVE_TITLE } from './practice.js';

export { DRIVE_TITLE };

// The plan Jerry starts, and the wording he would give each line if he
// changed it. Every line is different enough from the others that no two
// can be mistaken for each other.
const BASE = [
  'Saturday Picnic',
  'We meet at Riverside Park at noon, by the big oak.',
  'Everyone brings one dish to share.',
  'Jerry brings the blue cooler and the folding chairs.',
  'If it rains, we move to the community hall.',
  'Games start at two: frisbee, cards, and a short walk.',
  'We pack up by five and leave the park as we found it.',
];
const ALT = [
  'Saturday Picnic by the River',
  'We meet at Riverside Park at one, by the big oak.',
  'Everyone brings one dish and something to drink.',
  'Jerry brings the blue cooler, the folding chairs, and plenty of ice.',
  'If it rains, we move to the community hall on Elm Street.',
  'Games start at three: frisbee, cards, and a short walk.',
  'We pack up by six and leave the park as we found it.',
];
const JERRY_LINES = [
  'Jerry can bring a speaker for some music.',
  'Jerry will bring a speaker for music, too.',
];
// Lines Jerry may change without meeting the person's change, best first.
const CLEAN_ORDER = [5, 1, 4, 2, 6, 3];

export const DRIVE_CHECKS = [
  { id: 'save', title: 'Your save came back as a version' },
  { id: 'arrive', title: 'Jerry’s work arrived beside yours without touching yours' },
  { id: 'combine', title: 'Combining kept every word from both of you' },
  { id: 'decide', title: 'Your decision was applied exactly' },
  { id: 'who', title: 'Who wrote this names the right person for each paragraph' },
  { id: 'bring', title: 'Bring back returned the lost paragraph word for word' },
];

const slug = (s) => (s || 'unknown').toLowerCase().replace(/[^\w-]+/g, '-');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keysOf = (buf) => readDocx(buf).blocks.map(b => b.key ?? b.text);
const wordsOf = (keys) => keys.map(k => String(k).split('␞')[0].replace(/\s+/g, ' ').trim()).filter(Boolean);
// Long lines are quoted up to the last whole word that fits.
const short = (s, n = 48) => {
  const t = String(s).replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n);
  return `${(cut.lastIndexOf(' ') > n / 2 ? cut.slice(0, cut.lastIndexOf(' ')) : cut).replace(/[,.;:]$/, '')}…`;
};

// ---- Where the drive keeps its things ----------------------------------------

const driveDir = (ws) => path.join(ws.root, 'testdrive');
const driveFile = (ws) => path.join(String(ws.root), 'testdrive', 'drive.json');

function jerryWorkspace(ws, friend) {
  const jw = new Workspace(path.join(driveDir(ws), 'colleague'));
  const cfg = jw.config();
  if (cfg.author !== friend) jw.setConfig({ ...cfg, author: friend });
  return jw;
}

// No drive, or one whose record cannot be read, reads as no drive at all.
export function loadDrive(ws) {
  try { return JSON.parse(fs.readFileSync(driveFile(ws), 'utf8')); }
  catch { return null; }
}

function saveDrive(ws, s) {
  fs.mkdirSync(driveDir(ws), { recursive: true });
  fs.writeFileSync(driveFile(ws), JSON.stringify(s, null, 1));
  return s;
}

// Ends the drive and clears away Jerry's workspace. The practice document
// itself is the person's to keep or remove.
export function endDrive(ws) {
  fs.rmSync(driveDir(ws), { recursive: true, force: true });
}

// Moves a document from one workspace to another the way a colleague would,
// as one .docu file.
function send(dir, from, to, docId, author) {
  const file = path.join(dir, `send-${Date.now()}.docu`);
  exportBundle(from, docId, file, { author });
  try { return importBundle(to, file); }
  finally { fs.rmSync(file, { force: true }); }
}

// ---- Reading the shared document --------------------------------------------

function mainHead(ws, docId) {
  const store = ws.store(docId);
  const id = store.refs().branches.main;
  return { id, commit: store.commits()[id], store };
}

function keysAt(store, id) {
  return keysOf(store.getObject(store.commits()[id].blob));
}

// Paragraph runs that differ between two lists, found by longest common
// subsequence. Kept apart from the comparison code in diff.js on purpose, so
// a fault there cannot hide itself here.
function hunks(a, b) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  const matched = new Set();
  let i = 0, j = 0, open = null;
  const close = () => { if (open) { open.a1 = i; open.b1 = j; out.push(open); open = null; } };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { close(); matched.add(i); i++; j++; continue; }
    if (!open) open = { a0: i, b0: j };
    if (j >= m || (i < n && dp[i + 1][j] >= dp[i][j + 1])) i++; else j++;
  }
  close();
  // A run made only of empty paragraphs, which some editors add on saving,
  // is not a change anyone made on purpose.
  const real = out.filter(h => a.slice(h.a0, h.a1).some(Boolean) || b.slice(h.b0, h.b1).some(Boolean));
  return { hunks: real, matched };
}

// Every combination of decisions on a set of tracked changes, applied, as
// word lists. A correct decision must equal one of them exactly.
function everyOutcome(buf, groups) {
  const ids = groups.filter(g => g.settleable).map(g => g.id);
  if (ids.length > 8) return null;
  const outs = [];
  for (let mask = 0; mask < (1 << ids.length); mask++) {
    const d = Object.fromEntries(ids.map((id, k) => [id, mask & (1 << k) ? 'accept' : 'reject']));
    const settled = settleChanges(buf, d);
    outs.push({ mask, all: ids.length, words: wordsOf(keysOf(settled || buf)) });
  }
  return outs;
}

function setCheck(s, id, status, detail = '') {
  const c = s.checks.find(x => x.id === id);
  c.status = status;
  c.detail = detail;
}

// ---- Starting ---------------------------------------------------------------

// Jerry writes the plan in his own workspace and sends it, so the document
// arrives exactly as one from a real colleague does. A person who happens to
// share his name gets a different colleague, since two people with one name
// would read as one.
export function startDrive(ws, { me, mode = 'guided' }) {
  if (!me) throw new Error('A name is needed first, so your work and Jerry’s can be told apart');
  endDrive(ws);
  fs.mkdirSync(driveDir(ws), { recursive: true });
  const friend = slug(me) === 'jerry-garcia' ? 'Bob Weir' : 'Jerry Garcia';
  const jw = jerryWorkspace(ws, friend);
  const file = path.join(driveDir(ws), 'start.docx');
  fs.writeFileSync(file, makeDocx(BASE));
  const docId = jw.addDocument(file, { author: friend, title: DRIVE_TITLE });
  fs.rmSync(file, { force: true });
  send(driveDir(ws), jw, ws, docId, friend);
  const store = ws.store(docId);
  store.setMeta({ ...store.meta(), practice: true });
  ws.checkout(docId, 'main');
  const first = me.split(/\s+/)[0];
  return saveDrive(ws, {
    docId, me, friend, started: Date.now(), stage: 'save',
    mode: mode === 'explore' ? 'explore' : 'guided',
    startId: store.refs().branches.main,
    checks: DRIVE_CHECKS.map(c => ({ ...c, status: 'waiting', detail: '' })),
    says: `Hi ${first}. I started a plan for Saturday’s picnic and shared it with you. Change anything you like in it and save. I will be working in my own copy at the same time.`,
    route: null,
    facts: {},
  });
}

// ---- Watching the person ----------------------------------------------------

// Looks at the document and moves the drive on when the person has done the
// next thing. Returns the drive, and react when it is Jerry's turn; the
// caller decides how long he takes, so the engine stays free of timers.
export function observeDrive(ws, { event = null } = {}) {
  const s = loadDrive(ws);
  if (!s) return null;
  if (!ws.listDocuments().some(d => d.id === s.docId)) return { drive: s, gone: true };
  const { id: mainId, commit, store } = mainHead(ws, s.docId);
  const f = s.facts;
  let changed = false;

  if (s.stage === 'save' && mainId !== s.startId && mainId !== f.noChangeAt) {
    const now = keysAt(store, mainId);
    if (same(wordsOf(now), wordsOf(BASE))) {
      f.noChangeAt = mainId;
      s.says = 'I see a save, but the words read the same as before. Change a sentence, then save again.';
    } else {
      checkSave(s, store, mainId, commit);
      s.says = 'Got it, thanks. Let me have a look at what you changed.';
      s.stage = 'jerry1';
    }
    changed = true;
  } else if (s.stage === 'combine' && commit.parents && commit.parents.length === 2
    && commit.parents[1] === f.jerryHead) {
    checkCombine(s, store, mainId, commit);
    changed = true;
  } else if (s.stage === 'decide' && mainId !== f.mergeId) {
    const buf = store.getObject(commit.blob);
    if (!pendingChanges(buf).length) { checkDecide(s, store, mainId, commit); changed = true; }
  } else if (s.stage === 'who' && event === 'who') {
    checkWho(s, ws, store, mainId);
    s.stage = 'jerry2';
    changed = true;
  } else if (s.stage === 'lost') {
    const now = keysAt(store, mainId);
    if (!now.includes(f.lost.key)) {
      f.lostAt = mainId;
      s.stage = 'bring';
      changed = true;
    }
  } else if (s.stage === 'bring') {
    const now = keysAt(store, mainId);
    if (now.includes(f.lost.key)) { checkBring(s, store, mainId, commit); changed = true; }
  }
  if (changed) saveDrive(ws, s);
  return { drive: s, react: s.stage === 'jerry1' || s.stage === 'jerry2' };
}

function checkSave(s, store, mainId, commit) {
  // The version must hold readable content filed under its own fingerprint,
  // and its words must differ from the plan as Jerry sent it.
  s.route = /^Saved/.test(commit.message || '') ? 'editor' : 'page';
  try {
    const buf = store.getObject(commit.blob);
    readDocx(buf);
    setCheck(s, 'save', 'passed', s.route === 'editor'
      ? 'Saved from your editor and read back as a proper Word file.'
      : 'Saved from the page. Press Edit next time to try your own editor too.');
  } catch (err) {
    setCheck(s, 'save', 'failed', `The saved version could not be read back: ${err.message}`);
  }
}

// ---- Jerry's turns ----------------------------------------------------------

// Performs Jerry's next move. Returns where his work landed: on the
// person's main line, when it could simply move forward, or beside it.
export function jerryActs(ws) {
  const s = loadDrive(ws);
  if (!s) return null;
  const out = s.stage === 'jerry1' ? jerryDisagrees(ws, s) : s.stage === 'jerry2' ? jerryLoses(ws, s) : null;
  saveDrive(ws, s);
  return out && { ...out, drive: s };
}

// Jerry changes the first thing the person changed, in his own way, so the
// two meet, and adds a detail somewhere the person did not touch, so one
// change comes in by itself.
function plan(U) {
  const { hunks: hs, matched } = hunks(BASE, U);
  const first = hs[0];
  const J = [...BASE];
  let conflict;
  if (first.a1 > first.a0) {
    const i = first.a0;
    const words = new Set(wordsOf(U));
    const text = words.has(ALT[i]) ? `${ALT[i].replace(/\.$/, '')}, says Jerry.` : ALT[i];
    J[i] = text;
    conflict = { kind: U.slice(first.b0, first.b1).some(Boolean) ? 'edit' : 'removed', index: i, jerry: text, base: BASE[i],
      user: U.slice(first.b0, first.b1).filter(Boolean) };
  } else {
    const words = new Set(wordsOf(U));
    const text = JERRY_LINES.find(l => !words.has(l)) || `${JERRY_LINES[0]} Really.`;
    J.splice(first.a0, 0, text);
    conflict = { kind: 'insert', index: first.a0, jerry: text, user: U.slice(first.b0, first.b1).filter(Boolean) };
  }
  // A line far enough from the person's first change that the two cannot
  // run together, and with every neighbor untouched by any of their changes.
  const clear = (c) => (c <= first.a0 - 2 || c >= first.a1 + 1)
    && [c - 1, c, c + 1].every(k => k < 0 || k >= BASE.length || matched.has(k));
  const c = CLEAN_ORDER.find(clear);
  let clean = null;
  if (c !== undefined) {
    J[J.indexOf(BASE[c])] = ALT[c];
    clean = { index: c, base: BASE[c], jerry: ALT[c] };
  }
  return { J, conflict, clean };
}

function jerryDisagrees(ws, s) {
  const jw = jerryWorkspace(ws, s.friend);
  const before = mainHead(ws, s.docId);
  const U = keysAt(before.store, before.id);
  const { J, conflict, clean } = plan(U);
  // Saved in his copy the way a save in Word is kept, then sent across.
  jw.checkout(s.docId, 'main');
  fs.writeFileSync(jw.workingPath(s.docId, 'main'), makeDocx(J));
  jw.commitWorkingFile(s.docId, { author: s.friend, message: 'Saved in Word' });
  send(driveDir(ws), jw, ws, s.docId, s.friend);

  const after = mainHead(ws, s.docId);
  const branch = `${slug(s.friend)}/main`;
  const theirs = after.store.refs().branches[branch];
  const f = s.facts;
  Object.assign(f, { U, J, conflict, clean, jerryHead: theirs, jerryBranch: branch, uAt: before.id });
  if (after.id !== before.id) {
    setCheck(s, 'arrive', 'failed', 'Your own copy moved when Jerry’s work arrived. It should have stayed exactly as you left it.');
  } else if (!theirs) {
    setCheck(s, 'arrive', 'failed', 'Jerry’s work did not arrive as a copy of its own.');
  } else if (!same(keysAt(after.store, theirs), J)) {
    setCheck(s, 'arrive', 'failed', 'Jerry’s copy arrived with different words from the ones he saved.');
  } else if (after.store.commits()[theirs].author !== s.friend) {
    setCheck(s, 'arrive', 'failed', 'Jerry’s version arrived under a different name.');
  } else {
    setCheck(s, 'arrive', 'passed', 'His copy arrived whole, under his name, and yours was not touched.');
  }

  const mine = conflict.kind === 'insert'
    ? `You added “${short(conflict.user[0] || '')}”. I added a line in the same place, so the plan has two ideas there.`
    : conflict.kind === 'removed'
      ? `You removed “${short(conflict.base)}”, but I had just changed it in my copy.`
      : `I saw you changed “${short(conflict.base)}”. I changed that line too, so there are two versions of it now.`;
  const extra = clean
    ? ` I also added a small detail to “${short(clean.base)}”.`
    : ' You changed nearly everything, so I left the rest alone.';
  s.says = `${mine}${extra} I sent you my copy.`;
  s.stage = 'combine';
  return { landed: 'beside' };
}

function jerryLoses(ws, s) {
  const jw = jerryWorkspace(ws, s.friend);
  const before = mainHead(ws, s.docId);
  const F = keysAt(before.store, before.id);
  // The paragraph to lose: one of his own original lines, preferably the one
  // about what he is bringing, since that is the one he would be tidying.
  const pick = [BASE[3], ...BASE.slice(1)].find(t => F.indexOf(t) > 0)
    || F.find((t, k) => k > 0 && wordsOf([t]).length);
  const at = F.indexOf(pick);
  // Jerry catches up with the person first, through the same kind of file.
  send(driveDir(ws), ws, jw, s.docId, s.me);
  // His main line simply moves forward to the person's, since theirs grew
  // out of his. Should it not, he combines theirs in, as anyone would.
  if (mainHead(jw, s.docId).id !== before.id) {
    const theirBranch = `${slug(s.me)}/main`;
    if (jw.store(s.docId).refs().branches[theirBranch]) jw.merge(s.docId, theirBranch, 'main', { author: s.friend });
  }
  const jh = mainHead(jw, s.docId);
  const theirs = keysAt(jh.store, jh.id);
  const k = theirs.indexOf(pick);
  jw.checkout(s.docId, 'main');
  const buf = jh.store.getObject(jh.commit.blob);
  fs.writeFileSync(jw.workingPath(s.docId, 'main'), removeBlock(buf, k < 0 ? at : k));
  jw.commitWorkingFile(s.docId, { author: s.friend, message: 'Saved in Word' });
  send(driveDir(ws), jw, ws, s.docId, s.friend);

  const after = mainHead(ws, s.docId);
  s.facts.lost = { key: pick, text: wordsOf([pick])[0], before: at > 0 ? F[at - 1] : null, from: before.id };
  s.facts.jerryHead = after.store.refs().branches[s.facts.jerryBranch];
  const moved = after.id !== before.id;
  s.says = moved
    ? `Oh no. While tidying my copy I deleted “${short(s.facts.lost.text)}” by mistake, and it came across to you. Could you bring it back?`
    : `Oh no. While tidying my copy I deleted “${short(s.facts.lost.text)}” by mistake. Combine my copy in, then bring that line back?`;
  s.stage = 'lost';
  return { landed: moved ? 'main' : 'beside', was: before.id };
}

// ---- The checks -------------------------------------------------------------

// What must be true of any correct combination, whatever either person did:
// keeping every reading as it was gives back every word the person wrote,
// taking every change gives every word Jerry wrote, and anything neither of
// them changed is in both. When the person did not save again after Jerry
// answered, the exact result of keeping everything is known in advance too.
function checkCombine(s, store, mergeId, commit) {
  const f = s.facts;
  f.mergeId = mergeId;
  const buf = store.getObject(commit.blob);
  const groups = pendingChanges(buf);
  const all = (choice) => wordsOf(keysOf(settleChanges(buf,
    Object.fromEntries(groups.filter(g => g.settleable).map(g => [g.id, choice]))) || buf));
  const kept = all('reject');
  const taken = all('accept');
  const ours = keysAt(store, commit.parents[0]);
  const theirs = keysAt(store, commit.parents[1]);
  const base = new Set(wordsOf(BASE));
  const oursW = wordsOf(ours), theirsW = wordsOf(theirs);
  const problems = [];
  if (groups.some(g => !g.settleable)) problems.push('a disagreement was written in a form that cannot be decided');
  for (const w of oursW) if (!base.has(w) && !kept.includes(w)) problems.push(`your words “${short(w)}” are missing`);
  for (const w of theirsW) if (!base.has(w) && !taken.includes(w)) problems.push(`Jerry’s words “${short(w)}” are missing`);
  for (const w of base) {
    if (oursW.includes(w) && theirsW.includes(w) && (!kept.includes(w) || !taken.includes(w))) {
      problems.push(`the untouched line “${short(w)}” went missing`);
    }
  }
  if (!problems.length && f.clean && commit.parents[0] === f.uAt) {
    const want = wordsOf(ours.map(k => (k === f.clean.base ? f.clean.jerry : k)));
    if (!same(kept, want)) problems.push('Jerry’s separate detail did not come in by itself where it belongs');
  }
  if (!problems.length && commit.parents[0] === f.uAt && !groups.length) {
    problems.push('the line you both changed was not kept for a decision');
  }
  setCheck(s, 'combine', problems.length ? 'failed' : 'passed', problems.length
    ? `When combining, ${problems.slice(0, 3).join('; ')}.`
    : 'Every word from both of you is there, and the line you both changed waits for your decision.');
  if (groups.length) {
    s.stage = 'decide';
    s.says = 'Both versions of that line are on the page now, each marked with its writer’s name. Pick the one you like.';
  } else {
    setCheck(s, 'decide', 'untried', 'Your later saves left nothing for the two of you to disagree on, so there was nothing to decide.');
    s.stage = 'who';
    s.says = 'My work came in by itself, with nothing to decide. Now press Who wrote this? to see whose words are whose.';
  }
}

// A decision must leave exactly what one combination of choices gives, and
// nothing waiting. Decided in an editor along with other typing, the result
// cannot be held to that, and the check says so rather than guessing.
function checkDecide(s, store, mainId, commit) {
  const f = s.facts;
  const merged = store.getObject(store.commits()[f.mergeId].blob);
  const outcomes = everyOutcome(merged, pendingChanges(merged));
  const now = wordsOf(keysAt(store, mainId));
  const hit = outcomes && outcomes.find(o => same(o.words, now));
  const fromHere = /^Settled/.test(commit.message || '');
  if (hit) {
    setCheck(s, 'decide', 'passed', fromHere ? 'Decided here, and the page holds exactly the readings you chose.'
      : 'Decided in your editor, and the result is exactly the readings you chose.');
  } else if (fromHere) {
    setCheck(s, 'decide', 'failed', 'The decided version does not match any combination of the choices offered.');
  } else {
    setCheck(s, 'decide', 'untried', 'You decided in your editor and changed other words as well, so the exact result could not be checked. Nothing is left waiting, which is right.');
  }
  const tookMine = now.includes(f.conflict.jerry);
  s.says = `${tookMine ? 'Thanks for going with my wording!' : 'You kept your wording. Fair enough!'} Now press Who wrote this? above the page to see whose words are whose.`;
  s.stage = 'who';
}

// Every paragraph is credited to the first version, among those leading to
// the newest, that held exactly that paragraph. That is a different way of
// working it out from the one Who wrote this uses, so the two agreeing means
// something.
function checkWho(s, ws, store, mainId) {
  const commits = store.commits();
  const line = [];
  const seen = new Set();
  const walk = [mainId];
  while (walk.length) {
    const id = walk.pop();
    if (!id || seen.has(id) || !commits[id]) continue;
    seen.add(id);
    line.push({ id, ...commits[id] });
    walk.push(...(commits[id].parents || []));
  }
  line.sort((a, b) => a.ts - b.ts);
  const held = line.map(c => ({ author: c.author, keys: new Set(keysAt(store, c.id)) }));
  const got = ws.whoWrote(s.docId, 'main');
  const keys = keysAt(store, mainId);
  const wrong = [];
  let named = 0;
  keys.forEach((k, i) => {
    if (!wordsOf([k]).length) return;
    const first = held.find(h => h.keys.has(k));
    if (!first) return;
    named++;
    const said = got[i] && got[i].author;
    if (said !== first.author) wrong.push(`“${short(wordsOf([k])[0], 32)}” was credited to ${said || 'nobody'}, not ${first.author}`);
  });
  setCheck(s, 'who', wrong.length ? 'failed' : 'passed', wrong.length
    ? wrong.slice(0, 2).join('; ') + '.'
    : `All ${named} paragraphs carry the right name.`);
  s.says = 'There we are, our names beside our paragraphs. Give me a moment, I am tidying up my copy.';
}

// The paragraph must come back once, word for word, after the paragraph it
// used to follow, with nothing else in the document moved or changed.
function checkBring(s, store, mainId, commit) {
  const f = s.facts;
  const now = keysAt(store, mainId);
  const prev = keysAt(store, commit.parents[0]);
  const at = now.indexOf(f.lost.key);
  const without = now.filter((k, i) => i !== at);
  const once = now.filter(k => k === f.lost.key).length === 1;
  const placed = !f.lost.before || !prev.includes(f.lost.before) || now[at - 1] === f.lost.before;
  const untouched = same(without, prev);
  const viaBringBack = /^Brought back/.test(commit.message || '');
  if (once && placed && untouched) {
    setCheck(s, 'bring', viaBringBack ? 'passed' : 'untried', viaBringBack
      ? 'Back in its place, word for word, and nothing else moved.'
      : 'You typed it back yourself, which works too, so Bring back itself was not tried.');
  } else if (viaBringBack) {
    setCheck(s, 'bring', 'failed', !once ? 'The paragraph came back more than once.'
      : !placed ? 'The paragraph came back in the wrong place.' : 'Bringing it back also changed other paragraphs.');
  } else {
    setCheck(s, 'bring', 'untried', 'The paragraph is back, along with other changes you made at the same time, so the exact result could not be checked.');
  }
  s.stage = 'done';
  const failed = s.checks.filter(c => c.status === 'failed').length;
  s.says = failed
    ? 'Thanks for the test drive. Something did not go as it should; the list below says what.'
    : 'You got it back. Thanks for the test drive, that was everything!';
}

// Guided shows every step with its reason and rings the control to press;
// explore lets the person find their own way, with a hint when they ask.
// Either way Jerry works alongside them and every step is checked.
export function setDriveMode(ws, mode) {
  const s = loadDrive(ws);
  if (!s) return null;
  s.mode = mode === 'explore' ? 'explore' : 'guided';
  return saveDrive(ws, s);
}

// The public picture of the drive, for the interface.
export function driveStatus(ws) {
  const s = loadDrive(ws);
  if (!s) return null;
  return {
    docId: s.docId, friend: s.friend, stage: s.stage, says: s.says, route: s.route,
    mode: s.mode || 'guided',
    checks: s.checks, lostFrom: s.facts.lost ? s.facts.lost.from : null,
    lostText: s.facts.lost ? s.facts.lost.text : null,
  };
}
