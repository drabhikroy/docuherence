// ui.test.js
// Runs the real interface inside jsdom against a stand-in bridge, checking
// the paths a person actually takes: Home and its ways to start, opening a
// document, the next step line, the history, comparing, bringing a paragraph
// back, deciding on changes, who wrote what, the people panel, settings,
// help with Show me, and that text typed by people is always escaped.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(__dirname, '../src/ui/index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(__dirname, '../src/ui/app.js'), 'utf8');

const NOW = Date.now();

function fixture() {
  const commits = [
    { id: 'c1', label: 'v0.0.1', message: 'First version', author: 'Abhik', ts: NOW - 8.64e7, parents: [], branch: 'main', published: false },
    { id: 'c2', label: 'v0.0.2', message: 'Saved in Word', author: 'Abhik', ts: NOW - 3.6e6, parents: ['c1'], branch: 'main', published: false, name: 'Board draft' },
    { id: 'c3', label: 'v1.0', message: 'Published milestone', author: 'Abhik', ts: NOW - 60000, parents: ['c2'], branch: 'main', published: true },
    { id: 'c4', label: 'v0.0.1', message: 'Counsel pass on clause 4', author: 'Priya', ts: NOW - 120000, parents: ['c2'], branch: 'counsel', published: false },
  ];
  return {
    state: {
      documents: [{
        id: 'doc1', title: 'Q3 Report <script>alert(1)</script>', archived: false, collection: null,
        branch: 'main', branches: ['main', 'counsel'],
        latest: { label: 'v1.0', ts: NOW - 60000, author: 'Abhik' }, versions: 3,
      }],
      config: { author: 'Abhik', syncFolder: null },
      watching: ['doc1'],
      version: '0.11.0',
      activity: [{ docId: 'doc1', author: 'Jerry Garcia', action: 'editing', ts: Date.now() }],
      settings: { theme: 'dark', colorVision: 'deuteranopia', author: 'Abhik', tourSeen: true },
    },
    versions: {
      head: 'main',
      branches: { main: 'c3', counsel: 'c4' },
      commits,
      meta: { title: 'Q3 Report <script>alert(1)</script>', archived: false },
      extras: {
        tasks: [{ id: 't1', text: 'Check appendix', assignee: 'Priya', due: null, done: false, ts: NOW }],
        discussions: [{ id: 'd1', author: 'Priya', text: 'Numbers look right to me', versionId: 'c2', ts: NOW }],
      },
    },
    who: [
      { commitId: 'c1', author: 'Abhik', ts: NOW - 8.64e7 },
      { commitId: 'c2', author: 'Priya <img src=x>', ts: NOW - 3.6e6 },
      null,
    ],
    changes: [{
      id: 'g2', blocks: [2], authors: ['Priya'], proposedBy: ['Priya'], removedBy: ['Abhik'],
      accepted: ['Opening July 10'], rejected: ['Opening July 3 <script>'], segments: [], settleable: true,
    }],
    selfTest: {
      passed: false, ms: 900, platform: 'darwin arm64', node: '22', electron: '43',
      results: [
        { id: 'add', title: 'Bringing in a Word file keeps its first version', status: 'passed' },
        { id: 'combine', title: 'Two people combine', status: 'failed', detail: 'expected <b>both</b> changes' },
        { id: 'who', title: 'Who wrote this', status: 'skipped' },
      ],
    },
    removed: [{ id: 'doc9', title: 'Old <b>plan</b>', removed: NOW - 2 * 8.64e7, versions: 3 }],
    compare: {
      stats: { inserted: 1, deleted: 1, edited: 1, moved: 0 },
      rows: [
        { type: 'same', a: 0, b: 0, text: 'Untouched opening' },
        { type: 'edited', a: 1, b: 1, segments: [{ op: 'eq', text: 'Revenue ' }, { op: 'del', text: 'fell' }, { op: 'ins', text: 'rose' }] },
        { type: 'inserted', b: 2, text: 'A whole new paragraph' },
        { type: 'deleted', a: 2, text: 'An abandoned paragraph' },
      ],
    },
  };
}

// Builds a DOM with the real markup and script, plus a recording mock bridge.
async function boot(mutate = null, overrides = null) {
  const fx = fixture();
  if (typeof mutate === 'function') mutate(fx);
  const calls = [];
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  // jsdom does not ship matchMedia; the app only reads it for the system
  // theme, so a quiet stub reporting a light system is enough here.
  window.matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} });
  const record = (name, ret) => (...args) => { calls.push([name, ...args]); return Promise.resolve(ret); };
  window.docuherence = {
    state: record('state', fx.state),
    listEditors: record('listEditors', [{ id: 'libreoffice', name: 'LibreOffice', path: '/Applications/LibreOffice.app' }]),
    versions: record('versions', fx.versions),
    compare: record('compare', fx.compare),
    setSettings: (s) => { calls.push(['setSettings', s]); return Promise.resolve(s); },
    addDocumentDialog: record('addDocumentDialog', 'doc1'),
    createDocument: record('createDocument', 'doc1'),
    setDriveMode: (mode) => { calls.push(['setDriveMode', mode]); return Promise.resolve({ ...fx.state.drive, mode }); },
    keepPracticeCopy: record('keepPracticeCopy', { docId: 'doc9', title: 'Saturday Picnic' }),
    openDocument: record('openDocument', '/tmp/x.docx'),
    documentModel: record('documentModel', {
      path: '/tmp/x.docx',
      fingerprint: 'abc123',
      model: {
        page: { width: 12240, left: 1440, right: 1440 },
        editableCount: 2,
        blocks: [
          { index: 0, kind: 'paragraph', editable: true, heading: 1, style: 'Heading1', justify: 'left', listed: false, text: 'Summer Tour Plan', runs: [{ text: 'Summer Tour Plan', bold: false, italic: false, underline: false }] },
          { index: 1, kind: 'paragraph', editable: true, heading: 0, style: '', justify: 'left', listed: false, text: 'Opening night is July 3.', runs: [{ text: 'Opening night is ', bold: false, italic: false, underline: false }, { text: 'July 3', bold: true, italic: false, underline: false }, { text: '.', bold: false, italic: false, underline: false }] },
          { index: 2, kind: 'paragraph', editable: false, reason: 'tracked changes', heading: 0, justify: 'left', listed: false, text: 'A tracked paragraph.', runs: [],
            segments: [{ op: 'eq', text: 'Opening ', author: '' }, { op: 'del', text: 'July 3', author: 'Priya <b>' }, { op: 'ins', text: 'July 10', author: 'Priya <b>' }] },
        ],
      },
    }),
    applyEdits: record('applyEdits', { commit: { id: 'c9', label: 'v0.0.4', published: false }, model: null, fingerprint: 'def456' }),
    structureEdit: record('structureEdit', { model: null }),
    importVersion: record('importVersion', null),
    branch: record('branch'),
    checkout: record('checkout', '/tmp/x.docx'),
    merge: record('merge', { label: 'v0.0.4', conflicts: 1 }),
    revert: record('revert', {}),
    publish: record('publish', { label: 'v2.0' }),
    nameVersion: record('nameVersion'),
    describeVersion: record('describeVersion', true),
    importReturned: record('importReturned', { branch: 'review-client', commit: { id: 'c9' } }),
    renameDocument: record('renameDocument'),
    archiveDocument: record('archiveDocument'),
    setCollection: record('setCollection'),
    deleteDocument: record('deleteDocument', true),
    exportVersion: record('exportVersion', null),
    addTask: record('addTask', {}),
    setTaskDone: record('setTaskDone'),
    addComment: record('addComment', {}),
    exportBundle: record('exportBundle', null),
    importBundle: record('importBundle', null),
    setSyncFolder: record('setSyncFolder', null),
    clearSyncFolder: record('clearSyncFolder'),
    syncNow: record('syncNow', []),
    reveal: record('reveal'),
    readLicense: record('readLicense', 'PolyForm Noncommercial License 1.0.0\n\nRequired Notice: Copyright Abhik Roy'),
    openLatestRelease: record('openLatestRelease'),
    whoWrote: record('whoWrote', fx.who),
    bringBack: record('bringBack', { id: 'c9', label: 'v0.0.5', published: false }),
    changeReport: record('changeReport', { path: '/tmp/changes.docx' }),
    pendingChanges: record('pendingChanges', fx.changes),
    settle: record('settle', { id: 'c9', label: 'v0.0.5', published: false }),
    listRemoved: record('listRemoved', fx.removed),
    restoreRemoved: record('restoreRemoved', 'doc1'),
    purgeRemoved: record('purgeRemoved', true),
    writeBackup: record('writeBackup', { documents: 1, path: '/tmp/b.docubackup' }),
    readBackup: record('readBackup', { restored: [{ docId: 'doc1', added: 2 }], failed: [] }),
    verify: record('verify', { documents: 1, versions: 4, problems: [] }),
    runSelfTest: record('runSelfTest', fx.selfTest),
    saveSelfTest: record('saveSelfTest', '/tmp/check.txt'),
    startDrive: record('startDrive', 'doc1'),
    driveEvent: (name) => { calls.push(['driveEvent', name]); return Promise.resolve({ ...fx.state.drive, stage: 'jerry2' }); },
    endDrive: record('endDrive', true),
    onChange: () => {},
    // Kept so a test can push news from the test drive or a drop the way the
    // main process would.
    onDrive: (fn) => { window.driveNews = fn; },
    onDropped: (fn) => { window.droppedNews = fn; },
    onVersionRecorded: () => {},
    onBundlesArrived: () => {},
    // Keeps hold of the page's handler, so a test can choose a menu item the
    // way the menu bar would.
    onMenu: (fn) => { window.menuChosen = fn; },
  };
  // A test that needs one capability to answer differently, such as a refusal
  // from the machine, replaces just that one rather than the whole bridge.
  if (overrides) {
    for (const [name, fn] of Object.entries(overrides)) {
      window.docuherence[name] = (...args) => { calls.push([name, ...args]); return Promise.resolve(fn(...args)); };
    }
  }
  window.eval(appJs);
  await new Promise(r => setTimeout(r, 30));
  return { dom, window, calls, fx };
}

const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));

async function openDoc(mutate = null, overrides = null) {
  const booted = await boot(mutate, overrides);
  booted.window.document.querySelector('.docrow').click();
  await tick();
  return booted;
}

// ---- Home ---------------------------------------------------------------------

test('Home leads with the last document, the four ways to start, then the documents', async () => {
  const { window } = await boot();
  const doc = window.document;
  assert.equal(doc.documentElement.dataset.theme, 'dark');
  assert.equal(doc.documentElement.dataset.cv, 'deuteranopia');
  const starts = [...doc.querySelectorAll('.startcard .startcard-title')].map(x => x.textContent);
  assert.deepEqual(starts, ['Bring in a Word file', 'Start a blank one', 'Open what someone sent', 'Practice with Jerry']);
  assert.ok(doc.querySelector('.resume[data-doc]'), 'the last document worked on is offered first');
  const card = doc.querySelector('.docrow');
  assert.ok(card, 'each document has a card');
  assert.match(card.textContent, /Q3 Report <script>/, 'the title reads as typed');
  assert.equal(doc.querySelector('script:not([src])'), null, 'and none of it runs');
  assert.match(card.textContent, /Jerry Garcia is editing now/, 'someone editing is said on the card');
  assert.equal(doc.querySelector('.brand').tagName, 'SPAN', 'the name is a label; Home has its own button');
  assert.ok(doc.querySelector('#btn-homenav[aria-current]'), 'and Home shows where you are');
});

test('a first run explains how it works and greets without a name', async () => {
  const { window } = await boot(fx => { fx.state.documents = []; fx.state.settings.author = ''; });
  const doc = window.document;
  assert.match(doc.querySelector('.home h1').textContent, /Welcome to Docuherence/);
  assert.equal(doc.querySelectorAll('.how-steps li').length, 3);
  assert.match(doc.querySelector('#whoami').textContent, /Add your name/);
});

test('the four ways to start each do what they say', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('#start-add').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'addDocumentDialog'));
  doc.querySelector('#btn-homenav').click();
  await tick();
  doc.querySelector('#start-receive').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'importBundle'));
  doc.querySelector('#start-sample').click();
  await tick();
  assert.equal(doc.querySelectorAll('#modal [data-mode]').length, 2, 'practice offers the guide or exploring alone');
  doc.querySelector('#modal [data-mode="guided"]').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'startDrive' && c[1] === 'guided'));
  doc.querySelector('#btn-homenav').click();
  await tick();
  doc.querySelector('#start-new').click();
  await tick();
  doc.querySelector('#m-input').value = 'Grant draft';
  doc.querySelector('#m-ok').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'createDocument' && c[1] === 'Grant draft'));
});

test('Recently removed lists removed documents safely and brings one back', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('#open-removed').click();
  await tick();
  const modal = doc.querySelector('#modal');
  assert.match(modal.textContent, /Old <b>plan<\/b>/, 'a removed title reads as typed');
  assert.equal(modal.querySelector('b b'), null);
  assert.match(modal.textContent, /28 days left/);
  modal.querySelector('[data-restore]').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'restoreRemoved' && c[1] === 'doc9'));
});

// ---- An open document --------------------------------------------------------

test('opening a document shows the page and the panel, with Home a press away', async () => {
  const { window } = await openDoc();
  const doc = window.document;
  assert.equal(doc.body.dataset.view, 'document');
  assert.ok(doc.querySelector('.page'), 'the page fills the middle');
  assert.ok(doc.querySelector('.panel'), 'with the panel beside it');
  assert.equal(doc.querySelector('#btn-homenav').hasAttribute('aria-current'), false, 'Home is no longer the current place');
  assert.match(doc.querySelector('.dochead h1').textContent, /Q3 Report <script>/);
  assert.match(doc.querySelector('.dochead').textContent, /Open in LibreOffice|Open in your editor/);
});

test('the next step asks for a name before anything else', async () => {
  const { window } = await openDoc(fx => { fx.state.settings.author = ''; });
  const step = window.document.querySelector('.nextstep');
  assert.match(step.textContent, /Add your name/);
  step.querySelector('[data-next="name"]').click();
  await tick();
  assert.match(window.document.querySelector('#modal h2').textContent, /Your name/);
});

test('changes waiting for a decision come next, and settling keeps one version', async () => {
  const { window, calls } = await openDoc();
  const doc = window.document;
  const step = doc.querySelector('.nextstep');
  assert.match(step.textContent, /1 change from Priya is waiting/);
  step.querySelector('[data-next="settle"]').click();
  await tick();
  const card = doc.querySelector('.settle-card');
  assert.ok(card, 'each change is laid out on its own');
  assert.match(card.textContent, /Opening July 3 <script>/, 'both readings are shown as typed');
  assert.match(card.textContent, /from Priya/);
  assert.ok(doc.querySelector('#settle-save').disabled, 'nothing can be saved before a choice');
  card.querySelector('[data-decide="accept"]').click();
  await tick();
  assert.equal(doc.querySelector('[data-decide="accept"]').getAttribute('aria-pressed'), 'true');
  doc.querySelector('#settle-save').click();
  await tick();
  const saved = calls.find(c => c[0] === 'settle');
  assert.deepEqual(JSON.parse(JSON.stringify(saved[2])), { g2: 'accept' });
});

test('a colleague’s waiting work is offered next, to look at or combine', async () => {
  const { window, calls } = await openDoc(fx => { fx.changes = []; });
  const doc = window.document;
  const step = doc.querySelector('.nextstep');
  assert.match(step.textContent, /Counsel has 1 version that is not in this one yet/);
  step.querySelector('[data-next="look"]').click();
  await tick();
  assert.ok(doc.querySelector('.center-head'), 'looking first shows what is different');
  doc.querySelector('#close-compare').click();
  await tick();
  doc.querySelector('.nextstep [data-next="combine"]').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'merge' && c[2] === 'counsel' && c[3] === 'main'));
  assert.match(doc.querySelector('#toasts').textContent, /waiting for you to decide/);
});

test('with nothing waiting, no next step line takes space, and the bar says how to type', async () => {
  const { window } = await openDoc(fx => {
    fx.changes = [];
    fx.versions.branches = { main: 'c3' };
    fx.versions.commits = fx.versions.commits.filter(c => c.branch === 'main');
  });
  assert.equal(window.document.querySelector('.nextstep'), null);
  assert.match(window.document.querySelector('.canvas-status').textContent, /All saved\. Click any paragraph to type/);
});

// ---- The page ---------------------------------------------------------------------

test('the page shows formatting, marks parts left to Word, and lays out tracked changes', async () => {
  const { window } = await openDoc();
  const doc = window.document;
  const heading = doc.querySelector('h2.para');
  assert.ok(heading, 'a Heading 1 nests under the document title');
  assert.match(heading.getAttribute('aria-label'), /Heading, level 1/);
  assert.ok(doc.querySelector('.para b'), 'bold text is shown bold');
  const tracked = doc.querySelector('.para.tracked');
  assert.ok(tracked.querySelector('del') && tracked.querySelector('ins'), 'tracked changes read as they would in Word');
  assert.match(tracked.querySelector('ins').getAttribute('title'), /Added by Priya <b>/);
  assert.equal(tracked.querySelector('b'), null);
  assert.equal(doc.querySelector('.blk.locked [contenteditable]'), null);
});

test('typing marks the paragraph and saving keeps one version against the file it was laid out from', async () => {
  const { window, calls } = await openDoc();
  const doc = window.document;
  const para = doc.querySelector('[data-block="1"]');
  para.textContent = 'Opening night is July 10.';
  para.dispatchEvent(new window.Event('input', { bubbles: true }));
  await tick(5);
  assert.match(doc.querySelector('.canvas-status').textContent, /1 paragraph changed, not saved yet/);
  assert.equal(doc.querySelector('#canvas-save').disabled, false);
  // Leaving the paragraph shows what changed, word by word.
  para.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
  assert.ok(para.querySelector('ins.mine') && para.querySelector('del.mine'), 'added and removed words are marked');
  para.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
  assert.equal(para.querySelector('ins, del'), null, 'and typing again happens on plain text');
  assert.equal(para.textContent, 'Opening night is July 10.');
  doc.querySelector('#canvas-save').click();
  await tick();
  const save = calls.find(c => c[0] === 'applyEdits');
  assert.deepEqual(JSON.parse(JSON.stringify(save[2])), [{ index: 1, text: 'Opening night is July 10.' }]);
  assert.equal(save[4], 'abc123', 'the save names the file it was written against');
});

test('undo my typing returns the page to what was saved', async () => {
  const { window, calls } = await openDoc();
  const doc = window.document;
  const para = doc.querySelector('[data-block="1"]');
  para.textContent = 'Something else';
  para.dispatchEvent(new window.Event('input', { bubbles: true }));
  doc.querySelector('#canvas-discard').click();
  await tick(5);
  assert.match(doc.querySelector('.canvas-status').textContent, /All saved/);
  assert.ok(!calls.some(c => c[0] === 'applyEdits'));
});

test('a document that moved underneath the page keeps the typing on screen', async () => {
  const { window, calls } = await openDoc(null, { applyEdits: () => ({ stale: true }) });
  const doc = window.document;
  const para = doc.querySelector('[data-block="1"]');
  para.textContent = 'Typed while it moved';
  para.dispatchEvent(new window.Event('input', { bubbles: true }));
  doc.querySelector('#canvas-save').click();
  await tick();
  assert.match(doc.querySelector('#toasts').textContent, /still on the page/);
  assert.ok(calls.filter(c => c[0] === 'documentModel').length >= 2, 'the page caught up');
});

test('who wrote this marks each paragraph and leads to that version', async () => {
  const { window, calls } = await openDoc();
  const doc = window.document;
  doc.querySelector('#who-toggle').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'whoWrote'));
  const marks = doc.querySelectorAll('.whomark');
  assert.equal(marks.length, 2, 'one mark per paragraph with a known writer');
  assert.match(marks[0].getAttribute('aria-label'), /Last changed by You/);
  assert.match(marks[1].getAttribute('title'), /Priya <img src=x>/);
  assert.equal(doc.querySelector('.page img'), null, 'a name is never markup');
  marks[1].click();
  await tick();
  assert.equal(doc.querySelector('.layer.expanded .layer-head').dataset.commit, 'c2');
});

// ---- The panel ---------------------------------------------------------------------

test('history lists versions under days, newest first, with actions on press', async () => {
  const { window, calls } = await openDoc();
  const doc = window.document;
  const heads = [...doc.querySelectorAll('.layer-head')].map(x => x.dataset.commit);
  assert.deepEqual(heads, ['c3', 'c4', 'c2', 'c1']);
  assert.ok(doc.querySelector('.dayhead'));
  doc.querySelector('.layer-head[data-commit="c2"]').click();
  await tick(5);
  const acts = [...doc.querySelectorAll('.layer-actions [data-act]')].map(b => b.dataset.act);
  assert.ok(acts.includes('revert') && acts.includes('returned') && acts.includes('compare-now'));
  doc.querySelector('[data-act="returned"]').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'importReturned' && c[2] === 'c2'));
});

test('comparing two versions, then bringing one paragraph back', async () => {
  const { window, calls } = await openDoc();
  const doc = window.document;
  doc.querySelector('#a-compare').click();
  await tick(5);
  doc.querySelector('.layer-head[data-commit="c1"]').click();
  await tick(5);
  doc.querySelector('.layer-head[data-commit="c3"]').click();
  await tick(5);
  doc.querySelector('#run-compare').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'compare' && c[2] === 'c1' && c[3] === 'c3'), 'older first, whatever the order chosen');
  const center = doc.querySelector('.center');
  assert.ok(center.querySelector('ins') && center.querySelector('del'));
  assert.match(center.textContent, /the version on the page/);
  const bring = center.querySelector('[data-bring-type="edited"]');
  assert.ok(bring, 'an edited paragraph can be brought back');
  bring.click();
  await tick();
  const call = calls.find(c => c[0] === 'bringBack');
  assert.deepEqual(JSON.parse(JSON.stringify(call.slice(1))), ['doc1', 'c1', { type: 'edited', a: 1, b: 1 }]);
  doc.querySelector('#change-report').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'changeReport'));
});

test('comparing two older versions offers no bringing back', async () => {
  const { window } = await openDoc();
  const doc = window.document;
  doc.querySelector('.layer-head[data-commit="c2"]').click();
  await tick(5);
  doc.querySelector('[data-act="compare-prev"]').click();
  await tick();
  assert.equal(doc.querySelector('[data-bring-type]'), null);
});

test('the map draws every version, milestones in gold, colored by who saved it', async () => {
  const { window, calls } = await openDoc();
  const doc = window.document;
  doc.querySelector('[data-tv="map"]').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'setSettings' && c[1].historyView === 'map'), 'the choice is remembered');
  assert.equal(doc.querySelectorAll('.mapnode').length, 4);
  assert.ok(doc.querySelector('.mapnode polygon'), 'the milestone is a diamond');
  const fills = [...doc.querySelectorAll('.mapnode circle[r="8"]')].map(c => c.getAttribute('fill'));
  assert.equal(new Set([fills[0], fills[1]]).size, 1, 'one person keeps one color');
  doc.querySelector('.mapnode[data-commit="c4"]').dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }));
  assert.match(doc.querySelector('.tipbox').textContent, /saved by Priya/);
});

test('comments and the to do list post from the panel', async () => {
  const { window, calls } = await openDoc();
  const doc = window.document;
  doc.querySelector('[data-panel="comments"]').click();
  await tick(5);
  assert.match(doc.querySelector('.comments').textContent, /Numbers look right to me/);
  doc.querySelector('#comment-text').value = 'Looks good';
  doc.querySelector('#comment-add').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'addComment' && c[2].text === 'Looks good'));
  doc.querySelector('#task-text').value = 'Check the totals';
  doc.querySelector('#task-who').value = 'Priya';
  doc.querySelector('#task-add').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'addTask' && c[2].text === 'Check the totals' && c[2].assignee === 'Priya'));
});

test('the people panel says who worked on it and what is waiting', async () => {
  const { window } = await openDoc();
  const doc = window.document;
  doc.querySelector('[data-panel="people"]').click();
  await tick(5);
  const panel = doc.querySelector('.panel-body').textContent;
  assert.match(panel, /You/);
  assert.match(panel, /Priya/);
  assert.match(panel, /1 version not in the copy on the page/);
  assert.ok(doc.querySelector('.waiting [data-next="combine"]'));
});

// ---- Dialogs ------------------------------------------------------------------------

test('removing a document can be undone straight away', async () => {
  const { window, calls } = await openDoc();
  const doc = window.document;
  doc.querySelector('#a-more').click();
  await tick(5);
  doc.querySelector('#mm-delete').click();
  await tick(5);
  assert.match(doc.querySelector('#modal').textContent, /30 days/);
  doc.querySelector('#m-ok').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'deleteDocument' && c[1] === 'doc1'));
  doc.querySelector('.toast-act').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'restoreRemoved' && c[1] === 'doc1'));
});

test('settings preview appearance live, and Cancel puts it back', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('#btn-settings').click();
  await tick(5);
  doc.querySelector('#s-theme [data-v="light"]').click();
  doc.querySelector('#s-cv [data-v="tritanopia"]').click();
  doc.querySelector('#s-size [data-v="largest"]').click();
  assert.equal(doc.documentElement.dataset.theme, 'light');
  assert.equal(doc.documentElement.dataset.cv, 'tritanopia');
  assert.equal(doc.documentElement.dataset.textSize, 'largest');
  doc.querySelector('#modal [data-close]').click();
  await tick(5);
  assert.equal(doc.documentElement.dataset.theme, 'dark');
  assert.equal(doc.documentElement.dataset.cv, 'deuteranopia');
  assert.ok(!calls.some(c => c[0] === 'setSettings' && c[1].theme === 'light'));
});

test('settings save every choice, and all five color settings are offered', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('#btn-settings').click();
  await tick(5);
  assert.equal(doc.querySelectorAll('#s-cv [data-v]').length, 5);
  doc.querySelector('#s-theme [data-v="light"]').click();
  doc.querySelector('#s-marks [data-v="off"]').click();
  doc.querySelector('#s-name').value = 'Abhik Roy';
  doc.querySelector('#s-save').click();
  await tick();
  const saved = calls.filter(c => c[0] === 'setSettings').at(-1)[1];
  assert.equal(saved.theme, 'light');
  assert.equal(saved.markArrivals, false);
  assert.equal(saved.author, 'Abhik Roy');
});

test('backing up, restoring, and checking the history are in settings', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('#btn-settings').click();
  await tick(5);
  doc.querySelector('#s-backup').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'writeBackup'));
  doc.querySelector('#s-restore').click();
  await tick();
  assert.match(doc.querySelector('#toasts').textContent, /adding 2 versions that were missing/);
  doc.querySelector('#s-verify').click();
  await tick();
  assert.match(doc.querySelector('#modal').textContent, /Your history is all there/);
});

test('the shared folder chip explains both ways of working together', async () => {
  const { window } = await boot();
  const doc = window.document;
  assert.equal(doc.querySelector('#btn-sync').getAttribute('aria-label'), 'Shared folder off');
  doc.querySelector('#btn-sync').click();
  await tick(5);
  const text = doc.querySelector('#modal').textContent;
  assert.match(text, /Send a file/);
  assert.match(text, /Share a folder/);
});

// ---- Help, Show me, and the welcome ---------------------------------------------------

test('help lists every guide, and each guide offers Show me', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('#btn-help').click();
  await tick(5);
  const cards = doc.querySelectorAll('[data-guide]');
  assert.ok(cards.length >= 6);
  assert.match(doc.querySelector('#modal').textContent, /no network code/);
  assert.match(doc.querySelector('#modal').textContent, /PolyForm Noncommercial License 1\.0\.0/);
  assert.match(doc.querySelector('#modal').textContent, /0\.11\.0 Beta/, 'the version shown comes from the machine');
  cards[0].click();
  await tick(5);
  assert.ok(doc.querySelector('#g-show'));
  assert.ok(doc.querySelectorAll('.guide-steps li').length >= 3);
});

test('Show me rings each part in turn and steps forward and back', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('#btn-help').click();
  await tick(5);
  doc.querySelector('[data-guide="start"]').click();
  await tick(5);
  doc.querySelector('#g-show').click();
  await tick(60);
  assert.ok(doc.querySelector('#walk.on .iris'), 'the circle is drawn');
  assert.equal(doc.querySelectorAll('#walk .walk-gyro svg').length, 4, 'a still ring and three traveling arcs');
  assert.match(doc.querySelector('.walk-card').textContent, /Step 1 of 3/);
  assert.match(doc.querySelector('.walk-title').textContent, /Ways to start/);
  doc.querySelector('#walk-next').click();
  await tick(60);
  assert.match(doc.querySelector('.walk-title').textContent, /Your name/);
  doc.querySelector('#walk-back').click();
  await tick(60);
  assert.match(doc.querySelector('.walk-title').textContent, /Ways to start/);
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await tick(5);
  assert.equal(doc.querySelector('#walk .iris'), null, 'Escape ends the walk');
});

test('Show me for a document part opens a document first', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('#btn-help').click();
  await tick(5);
  doc.querySelector('[data-guide="versions"]').click();
  await tick(5);
  doc.querySelector('#g-show').click();
  await tick(80);
  assert.ok(calls.some(c => c[0] === 'versions'), 'the most recent document was opened');
  assert.match(doc.querySelector('.walk-title').textContent, /Edit/);
});

test('the welcome opens once on a first run and ends with a walk or the practice document', async () => {
  const { window, calls } = await boot(fx => { fx.state.settings.tourSeen = false; });
  const doc = window.document;
  assert.ok(doc.querySelector('.tour'));
  for (let i = 0; i < 3; i++) { doc.querySelector('#tour-next').click(); await tick(5); }
  assert.ok(doc.querySelector('#tour-walk'));
  doc.querySelector('#tour-demo').click();
  await tick();
  assert.ok(doc.querySelector('#modal [data-mode="guided"]'), 'the welcome leads to practice with Jerry');
  assert.ok(calls.some(c => c[0] === 'setSettings' && c[1].tourSeen === true));
});

test('each menu item does what the matching control does', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  window.menuChosen('help');
  await tick(5);
  assert.match(doc.querySelector('#modal h2').textContent, /Help/);
  window.menuChosen('settings');
  await tick(5);
  assert.match(doc.querySelector('#modal h2').textContent, /Settings/);
  window.menuChosen('add');
  await tick();
  assert.ok(calls.some(c => c[0] === 'addDocumentDialog'));
  window.menuChosen('license');
  await tick();
  assert.match(doc.querySelector('#modal').textContent, /Required Notice/);
});

// ---- Words and safety -------------------------------------------------------------------

test('on Windows and Linux the wording names the computer, and AirDrop is left out', async () => {
  const { window } = await boot(fx => { fx.state.platform = 'win32'; });
  const doc = window.document;
  await tick(10);
  assert.equal(doc.documentElement.dataset.platform, 'win32');
  assert.match(doc.querySelector('main').textContent, /this computer/);
  assert.doesNotMatch(doc.querySelector('main').textContent, /this Mac/);
  doc.querySelector('#btn-help').click();
  await tick(10);
  doc.querySelector('[data-guide="send"]').click();
  await tick(10);
  assert.doesNotMatch(doc.querySelector('#modal').textContent, /this Mac|AirDrop/);
});

test('per element styles reach the page even though markup may not carry them', async () => {
  const { window } = await openDoc();
  const doc = window.document;
  assert.match(doc.querySelector('.page').style.getPropertyValue('--page-w'), /in$/);
  assert.equal(doc.querySelectorAll('[data-style]').length, 0, 'nothing is left waiting to be applied');
});

test('the interface never writes a style attribute the policy would refuse', () => {
  const offending = appJs.split('\n').map((line, i) => [i + 1, line]).filter(([, line]) => /\sstyle="/.test(line));
  assert.deepEqual(offending, [], 'use data-style, which is applied through script');
});

test('Escape steps back one level at a time', async () => {
  const { window } = await openDoc();
  const doc = window.document;
  doc.querySelector('.nextstep [data-next="settle"]').click();
  await tick();
  const esc = () => doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  esc();
  await tick(5);
  assert.ok(doc.querySelector('.page'), 'first back to the page');
  esc();
  await tick(5);
  assert.equal(doc.body.dataset.view, 'home', 'then back to Home');
});

// ---- Checking that it works ----------------------------------------------------------

test('the self check runs from Help and says plainly what worked and what did not', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('#btn-help').click();
  await tick(5);
  doc.querySelector('#h-check').click();
  await tick(5);
  assert.match(doc.querySelector('#modal h2').textContent, /Check that Docuherence works/);
  doc.querySelector('#sc-run').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'runSelfTest'));
  const rows = [...doc.querySelectorAll('.checklist li')];
  assert.deepEqual(rows.map(r => r.className), ['passed', 'failed', 'skipped']);
  assert.match(rows[1].textContent, /Did not work/);
  assert.match(rows[1].textContent, /expected <b>both<\/b> changes/, 'the detail reads as text');
  assert.equal(rows[1].querySelector('b'), null);
  assert.ok(rows[1].querySelector('.ck.bad'), 'a failure is marked by shape as well as color');
  assert.match(doc.querySelector('.verdict-line').textContent, /did not work as intended/);
  doc.querySelector('#sc-save').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'saveSelfTest'));
});

// A drive under way on the open document, at the step named.
function driving(stage, extra = {}) {
  return (fx) => {
    fx.state.drive = {
      docId: 'doc1', friend: 'Jerry Garcia', stage, busy: null, route: 'editor', lostFrom: 'c2', lostText: 'An abandoned paragraph',
      says: 'I saw you changed <b>that</b> line.',
      checks: [
        { id: 'save', title: 'Your save came back as a version', status: 'passed', detail: 'Saved from your editor.' },
        { id: 'arrive', title: 'Jerry arrived', status: 'passed', detail: '' },
        { id: 'combine', title: 'Combining kept every word', status: 'failed', detail: 'your words are missing' },
        { id: 'decide', title: 'Decision applied', status: 'untried', detail: 'nothing to decide' },
        { id: 'who', title: 'Who wrote this', status: 'waiting', detail: '' },
        { id: 'bring', title: 'Bring back', status: 'waiting', detail: '' },
      ],
      ...extra,
    };
  };
}

test('the test drive starts from the check window and opens the practice plan', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  window.menuChosen('selfcheck');
  await tick(5);
  assert.match(doc.querySelector('#modal').textContent, /Sample: Test Drive/);
  doc.querySelector('#sc-drive').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'startDrive'));
  assert.ok(calls.some(c => c[0] === 'versions' && c[1] === 'doc1'), 'the practice plan opens');
});

test('the test drive asks for a name before Jerry can tell whose work is whose', async () => {
  const { window, calls } = await boot(fx => { fx.state.settings.author = ''; });
  window.menuChosen('testdrive');
  await tick(5);
  window.document.querySelector('#modal [data-mode="explore"]').click();
  await tick(5);
  assert.equal(calls.some(c => c[0] === 'startDrive'), false);
  assert.match(window.document.querySelector('#modal h2').textContent, /Your name/);
});

test('the drive strip says what Jerry said, what to do, and points at it', async () => {
  const { window } = await openDoc(driving('combine'));
  const doc = window.document;
  const strip = doc.querySelector('#drive');
  assert.ok(strip, 'the strip sits above the page');
  assert.ok(strip.compareDocumentPosition(doc.querySelector('.nextstep')) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'and above the next step line it refers to');
  assert.match(strip.textContent, /Step 2 of 6/);
  assert.match(strip.textContent, /Combine it in/);
  assert.match(strip.querySelector('.drive-line').textContent, /<b>that<\/b>/, 'what Jerry says reads as text');
  doc.querySelector('#drive-checks').click();
  await tick(5);
  const rows = [...doc.querySelectorAll('#drive .checklist li')];
  assert.deepEqual(rows.map(r => r.className), ['passed', 'passed', 'failed', 'untried', 'waiting', 'waiting']);
  assert.ok(rows[3].querySelector('.ck.untried'), 'not tried has a shape of its own');
  doc.querySelector('#drive-show').click();
  await tick(5);
  assert.ok(doc.querySelector('#walk.on'), 'Show me rings the control');
});

test('news from Jerry redraws the strip in place, with him shown at work', async () => {
  const { window, fx } = await openDoc(driving('jerry1'));
  const doc = window.document;
  window.driveNews({ ...fx.state.drive, busy: 'Jerry is writing in his own copy' });
  await tick(5);
  assert.match(doc.querySelector('#drive .drive-busy').textContent, /writing in his own copy/);
  assert.ok(doc.querySelector('#drive .pulse'));
});

test('pressing Who wrote this tells the drive, and the lost paragraph is one press away', async () => {
  const { window, calls, fx } = await openDoc(driving('who'));
  const doc = window.document;
  doc.querySelector('#who-toggle').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'driveEvent' && c[1] === 'who'));
  window.driveNews({ ...fx.state.drive, stage: 'bring' });
  await tick(5);
  doc.querySelector('#drive-act').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'compare' && c[2] === 'c2'), 'compared from before it was lost');
  assert.ok(doc.querySelector('.bring'), 'with Bring this back beside it');
});

test('a finished drive gives a verdict, and finishing can keep a copy first', async () => {
  const { window, calls } = await openDoc(driving('done'));
  const doc = window.document;
  assert.match(doc.querySelector('#drive .verdict-line').textContent, /did not work as intended/);
  doc.querySelector('#drive-remove').click();
  await tick();
  assert.match(doc.querySelector('#modal').textContent, /appear under Your documents/);
  doc.querySelector('#de-copy').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'keepPracticeCopy'));
  assert.ok(calls.some(c => c[0] === 'endDrive' && c[1] === true));
  assert.match(doc.querySelector('#toasts').textContent, /Kept a copy as “Saturday Picnic”/);
});

test('a dropped file opens once it is in, and a refused one is named', async () => {
  const { window, calls } = await boot();
  window.droppedNews({ added: [{ docId: 'doc1', title: 'Plan' }], refused: ['notes.pdf'], more: 0 });
  await tick();
  assert.ok(calls.some(c => c[0] === 'versions' && c[1] === 'doc1'));
  assert.match(window.document.querySelector('#toasts').textContent, /notes\.pdf/);
});


// ---- Home lists real work apart from practice ------------------------------

test('Home lists only real work, tells same named documents apart, and orders by name on request', async () => {
  const { window } = await boot(fx => {
    const base = fx.state.documents[0];
    fx.state.documents = [
      { ...base, id: 'a1', title: 'Budget', preview: 'Budget \u00b7 First quarter figures', created: Date.UTC(2026, 6, 16), latest: { ...base.latest, ts: Date.now() - 1000 } },
      { ...base, id: 'a2', title: 'Budget', preview: 'Second draft for the board', created: Date.UTC(2026, 8, 12), latest: { ...base.latest, ts: Date.now() - 864e5 * 40 } },
      { ...base, id: 'p1', title: 'Sample: Test Drive', practice: true, preview: 'Picnic' },
    ];
  });
  const doc = window.document;
  const rows = [...doc.querySelectorAll('.home-docs .docrow')];
  assert.deepEqual(rows.map(r => r.dataset.doc), ['a1', 'a2'], 'practice is never listed with real work');
  assert.match(rows[0].querySelector('.p').textContent, /^First quarter figures/, 'how it begins, without repeating the title');
  assert.ok(rows.every(r => /Added/.test(r.querySelector('.t').textContent)), 'same named documents carry the day each came in');
  assert.deepEqual([...doc.querySelectorAll('.when-head')].map(h => h.textContent), ['Today', 'Older']);
  doc.querySelector('[data-sort="name"]').click();
  await tick(5);
  assert.equal(doc.querySelectorAll('.when-head').length, 0, 'A to Z drops the day headings');
  assert.equal(doc.querySelector('[data-sort="name"]').getAttribute('aria-pressed'), 'true');
});

test('guided practice gives the step, what to do, and why; exploring keeps it to a hint', async () => {
  const { window, calls } = await openDoc(driving('decide', { mode: 'guided' }));
  const doc = window.document;
  assert.equal(doc.querySelectorAll('#drive .drive-dots li').length, 6);
  assert.equal(doc.querySelectorAll('#drive .drive-dots li.done').length, 2);
  assert.match(doc.querySelector('#drive .drive-step-title').textContent, /Step 3 of 6: Settle a disagreement/);
  assert.match(doc.querySelector('#drive .drive-why').textContent, /keeps both/);
  doc.querySelector('#drive-mode').click();
  await tick();
  assert.ok(calls.some(c => c[0] === 'setDriveMode' && c[1] === 'explore'));
  assert.equal(doc.querySelector('#drive .drive-guide'), null, 'exploring hides the guide');
  doc.querySelector('#drive-hint').click();
  await tick(5);
  assert.ok(doc.querySelector('#drive .drive-guide'), 'until a hint is asked for');
});

test('the styles for Show me are all present', async () => {
  const css = fs.readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
  for (const rule of ['.walk {', '.iris {', '.walk-gyro {', '.walk-card {', '.walk-hand {', '@keyframes arc-travel', '#beacon']) {
    assert.ok(css.includes(rule), `${rule} is missing`);
  }
});

// The dark theme reaches the parts the browser draws itself, such as scroll
// bars, and the page in an open document, which once stayed white.
test('the dark theme covers scroll bars and the page', async () => {
  const css = fs.readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
  assert.match(css, /:root \{\s*color-scheme: light;/);
  assert.match(css, /html\[data-theme="dark"\] \{\s*color-scheme: dark;/);
  assert.match(css, /html\[data-theme="dark"\] \.page \{\s*background: #23252c;/);
  for (const rule of ['ins.mine', 'del.mine', '.para.tracked ins', '.locked-note']) {
    assert.ok(css.includes(`html[data-theme="dark"] .page .${rule.replace(/^\./, '')}`) || css.includes(`html[data-theme="dark"] .page .para ${rule}`), `dark ${rule} is missing`);
  }
});
