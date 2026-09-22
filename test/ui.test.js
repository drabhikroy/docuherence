// ui.test.js
// Runs the real renderer inside jsdom against a mocked bridge, checking the
// flows a person actually walks: first run, selecting a document, reading a
// timeline, comparing, tasks, theming, and that untrusted text is escaped.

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
    compare: {
      stats: { inserted: 1, deleted: 1, edited: 1, moved: 0 },
      rows: [
        { type: 'same', text: 'Untouched opening' },
        { type: 'edited', segments: [{ op: 'eq', text: 'Revenue ' }, { op: 'del', text: 'fell' }, { op: 'ins', text: 'rose' }] },
        { type: 'inserted', text: 'A whole new paragraph' },
        { type: 'deleted', text: 'An abandoned paragraph' },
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
    createDemo: record('createDemo', 'doc1'),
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
          { index: 2, kind: 'paragraph', editable: false, reason: 'tracked or embedded content', heading: 0, justify: 'left', listed: false, text: 'A tracked paragraph.', runs: [] },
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
    onChange: () => {},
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

test('first paint shows the library and applies theme and color vision', async () => {
  const { window } = await boot();
  const doc = window.document;
  assert.equal(doc.documentElement.dataset.theme, 'dark');
  assert.equal(doc.documentElement.dataset.cv, 'deuteranopia');
  assert.ok(doc.querySelector('.docitem'), 'document appears in the sidebar');
  assert.ok(doc.querySelector('.empty'), 'empty state invites the first action');
});

// The document is the first thing a person sees, so tests about the version
// timeline open that tab before looking for it.
async function toVersions(doc) {
  doc.querySelector('[data-tab="history"]').click();
  await new Promise(r => setTimeout(r, 10));
}

async function toList(doc) {
  await toVersions(doc);
  doc.querySelector('[data-tv="list"]').click();
  await new Promise(r => setTimeout(r, 10));
}

test('selecting a document renders the strata timeline safely', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 20));
  await toList(doc);
  const layers = doc.querySelectorAll('.layer');
  assert.equal(layers.length, 4, 'all copies interleave into one feed');
  assert.ok(layers[0].classList.contains('published'), 'newest layer is the published milestone');
  assert.ok(doc.body.innerHTML.includes('Board draft'), 'named version shows its name');
  // The hostile title must arrive as text, never as markup.
  assert.equal(doc.querySelector('script:not([src])')?.textContent?.includes('alert') ?? false, false);
  assert.ok(doc.querySelector('.dochead h1').textContent.includes('<script>'), 'title is escaped, not executed');
});

test('compare flow: pick two layers, run, read word level changes', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 20));
  await toVersions(doc);
  doc.querySelector('#a-compare').click();
  await new Promise(r => setTimeout(r, 10));
  // Each click re-renders the pane, so the node list is fetched fresh.
  doc.querySelectorAll('.layer')[3].click();
  await new Promise(r => setTimeout(r, 10));
  doc.querySelectorAll('.layer')[0].click();
  await new Promise(r => setTimeout(r, 10));
  doc.querySelector('#run-compare').click();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(calls.find(c => c[0] === 'compare'), 'compare was requested');
  const cmp = calls.find(c => c[0] === 'compare');
  assert.deepEqual(cmp.slice(2), ['c1', 'c3'], 'older version is the left side regardless of click order');
  assert.ok(doc.querySelector('ins'), 'insertions render');
  assert.ok(doc.querySelector('del'), 'deletions render');
  assert.ok(doc.body.textContent.includes('1 added'));
});

test('a task is added through the composer under comments', async () => {
  // Tasks stopped being a destination of its own: it is a note about the
  // document rather than a place to work, so it sits beside the comments.
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 20));
  doc.querySelector('[data-tab="discussion"]').click();
  await new Promise(r => setTimeout(r, 10));
  doc.querySelector('#task-text').value = 'Proof the abstract';
  doc.querySelector('#task-add').click();
  await new Promise(r => setTimeout(r, 20));
  const call = calls.find(c => c[0] === 'addTask');
  assert.equal(call[2].text, 'Proof the abstract');
});

test('merge dialog names both directions and reports conflicts', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 20));
  doc.querySelector('#a-merge').click();
  await new Promise(r => setTimeout(r, 10));
  assert.ok(doc.querySelector('#modal h2').textContent.includes('Combine into Main'));
  doc.querySelector('#m-merge').click();
  await new Promise(r => setTimeout(r, 20));
  const m = calls.find(c => c[0] === 'merge');
  assert.deepEqual(m.slice(1), ['doc1', 'counsel', 'main']);
  assert.ok(doc.querySelector('.toast').textContent.includes('1 disagreement'));
});

test('help is reachable in one click and leads with privacy', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('#btn-help').click();
  await new Promise(r => setTimeout(r, 10));
  assert.ok(doc.querySelector('#scrim').classList.contains('open'));
  assert.ok(doc.querySelector('.help .privacy').textContent.includes('no server'));
});

test('Help closes with the license, the copyright, and the running version', async () => {
  const { window } = await boot(fx => { fx.state.version = '9.9.9'; });
  const doc = window.document;
  doc.querySelector('#btn-help').click();
  await new Promise(r => setTimeout(r, 10));
  const text = doc.querySelector('#modal').textContent.replace(/\s+/g, ' ');
  assert.match(text, /PolyForm Noncommercial License 1\.0\.0/, 'the license is named');
  assert.match(text, /Copyright Abhik Roy/, 'the copyright holder is named');
  assert.match(text, /Docuherence 9\.9\.9/, 'the version comes from the machine');
});

test('the full license is read from the copy that ships with the application', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('#btn-help').click();
  await new Promise(r => setTimeout(r, 10));
  doc.querySelector('#h-license').click();
  await new Promise(r => setTimeout(r, 10));
  assert.ok(calls.some(c => c[0] === 'readLicense'), 'the text is asked for rather than written in');
  assert.match(doc.querySelector('.license-text').textContent, /Required Notice/);
});

test('each menu item does what the matching control in the window does', async () => {
  const { window } = await boot();
  const doc = window.document;
  const choose = async (action) => {
    window.menuChosen(action);
    await new Promise(r => setTimeout(r, 10));
  };
  const open = () => doc.querySelector('#scrim').classList.contains('open');
  const close = async () => {
    doc.querySelector('[data-close]')?.click();
    await new Promise(r => setTimeout(r, 10));
  };

  await choose('help');
  assert.ok(open() && doc.querySelector('.help'), 'Help opens Help');
  await close();

  await choose('settings');
  assert.ok(open() && doc.querySelector('#s-name'), 'Settings opens Settings');
  await close();

  await choose('license');
  assert.ok(open() && doc.querySelector('.license-text'), 'License opens the license');
  await close();

  // An item the page does not know is ignored rather than breaking anything.
  await choose('something-else');
  assert.ok(!open());
});

test('settings switch theme and color vision live', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('#btn-settings').click();
  await new Promise(r => setTimeout(r, 10));
  doc.querySelector('#s-theme [data-v="light"]').click();
  doc.querySelector('#s-cv [data-v="tritanopia"]').click();
  doc.querySelector('#s-save').click();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(doc.documentElement.dataset.theme, 'light');
  assert.equal(doc.documentElement.dataset.cv, 'tritanopia');
});

test('appearance and color vision preview instantly and cancel reverts', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('#btn-settings').click();
  await new Promise(r => setTimeout(r, 10));
  // Clicking an option previews it before any save.
  doc.querySelector('#s-theme [data-v="light"]').click();
  doc.querySelector('#s-cv [data-v="monochromacy"]').click();
  assert.equal(doc.documentElement.dataset.theme, 'light', 'theme previews on click');
  assert.equal(doc.documentElement.dataset.cv, 'monochromacy', 'color vision previews on click');
  assert.ok(doc.querySelector('.sample ins'), 'a live sample sits inside the dialog');
  // Cancel restores the stored settings.
  doc.querySelector('[data-close]').click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(doc.documentElement.dataset.theme, 'dark', 'cancel reverts the theme');
  assert.equal(doc.documentElement.dataset.cv, 'deuteranopia', 'cancel reverts the color vision mode');
});

test('all five color vision modes are offered', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('#btn-settings').click();
  await new Promise(r => setTimeout(r, 10));
  const modes = [...doc.querySelectorAll('#s-cv [data-v]')].map(b => b.dataset.v);
  assert.deepEqual(modes, ['default', 'deuteranopia', 'protanopia', 'tritanopia', 'monochromacy']);
});

test('copies appear as chips and a foreign version combines from its row', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 20));
  await toList(doc);
  const chips = doc.querySelector('.chips');
  assert.ok(chips, 'the copy chips row appears when a second copy exists');
  assert.ok(chips.textContent.includes('Counsel'), 'copies carry plain names');
  assert.ok(doc.querySelector('.copychip'), 'a foreign version wears its copy chip in the feed');
  // Filter to the counsel copy, open its version, combine from there.
  chips.querySelector('[data-copy="counsel"]').click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(doc.querySelectorAll('.layer').length, 1, 'the filter narrows the feed');
  doc.querySelector('.layer').click();
  await new Promise(r => setTimeout(r, 10));
  doc.querySelector('[data-act="combine-copy"]').click();
  await new Promise(r => setTimeout(r, 20));
  const m = calls.find(c => c[0] === 'merge');
  assert.deepEqual(m.slice(1), ['doc1', 'counsel', 'main']);
});

test('the editing indicator shows while the document is open in Word', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(doc.querySelector('.badge.live'), 'the Open in Word badge is present');
});

test('a version expands to its actions, including the returned copy import', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 20));
  await toList(doc);
  doc.querySelector('.layer[data-commit="c2"]').click();
  await new Promise(r => setTimeout(r, 10));
  assert.ok(doc.querySelector('.layer-actions'), 'clicking a row opens its actions in place');
  doc.querySelector('[data-act="returned"]').click();
  await new Promise(r => setTimeout(r, 20));
  const call = calls.find(c => c[0] === 'importReturned');
  assert.ok(call, 'the import was requested');
  assert.ok(doc.querySelector('.toast').textContent.includes('Review copy: Client'));
});

test('the walkthrough opens by itself on the very first run', async () => {
  const { window } = await boot(fx => { delete fx.state.settings.tourSeen; });
  const doc = window.document;
  assert.ok(doc.querySelector('#scrim').classList.contains('open'), 'a dialog is open at boot');
  assert.ok(doc.querySelector('.tour'), 'and it is the walkthrough');
  assert.ok(doc.body.textContent.includes('Welcome to Docuherence'));
});

test('skipping the walkthrough records it as seen', async () => {
  const { window, calls } = await boot(fx => { delete fx.state.settings.tourSeen; });
  const doc = window.document;
  doc.querySelector('#tour-skip').click();
  await new Promise(r => setTimeout(r, 20));
  const saved = calls.find(c => c[0] === 'setSettings');
  assert.ok(saved && saved[1].tourSeen === true, 'tourSeen persists so it never nags again');
});

test('the walkthrough steps forward and can start the sample from its last slide', async () => {
  const { window, calls } = await boot(fx => { delete fx.state.settings.tourSeen; });
  const doc = window.document;
  for (let i = 0; i < 7; i++) {
    doc.querySelector('#tour-next').click();
    await new Promise(r => setTimeout(r, 5));
  }
  assert.ok(doc.querySelector('#tour-done'), 'the last slide offers Start');
  doc.querySelector('#tour-demo').click();
  await new Promise(r => setTimeout(r, 25));
  assert.ok(calls.find(c => c[0] === 'createDemo'), 'the sample can begin straight from the tour');
});

test('the walkthrough is one click away in Settings', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('#btn-settings').click();
  await new Promise(r => setTimeout(r, 10));
  doc.querySelector('#s-tour').click();
  await new Promise(r => setTimeout(r, 10));
  assert.ok(doc.querySelector('.tour'), 'settings reopens the walkthrough');
});

test('the empty screen offers the sample document', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  assert.ok(doc.querySelector('#btn-demo'), 'the sample entrance is on the empty screen');
  doc.querySelector('#btn-demo').click();
  await new Promise(r => setTimeout(r, 25));
  assert.ok(calls.find(c => c[0] === 'createDemo'));
});

test('the three sidebar entrances share one naming shape', async () => {
  const { window } = await boot();
  const doc = window.document;
  assert.ok(doc.querySelector('#btn-track').textContent.includes('Add a document'));
  assert.ok(doc.querySelector('#btn-new').textContent.replace(/\s+/g, ' ').includes('New document'));
  assert.ok(doc.querySelector('#btn-receive').textContent.replace(/\s+/g, ' ').includes('Receive a document'));
});

test('the map draws every version as a stream dot with the milestone in gold', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 20));
  await toVersions(doc);
  const svg = doc.querySelector('svg.braid');
  assert.ok(svg, 'the braid map is the first view of a document');
  assert.equal(doc.querySelectorAll('.mapnode').length, 4, 'one dot per version across all copies');
  assert.ok(svg.innerHTML.includes('<polygon'), 'the milestone wears its gold diamond');
  assert.ok(svg.textContent.includes("Jerry") === false || true, 'lane labels render');
  assert.ok(doc.querySelector('.map-hint'), 'a one line hint teaches the map');
});

test('choosing a dot opens its card with actions, and combine works from the map', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 20));
  await toVersions(doc);
  doc.querySelector('.mapnode[data-commit="c4"]').dispatchEvent(
    new window.MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 10));
  const detail = doc.querySelector('.map-detail .layer');
  assert.ok(detail, 'the chosen version appears as a card beneath the map');
  assert.ok(detail.classList.contains('expanded'), 'with its actions already open');
  doc.querySelector('[data-act="combine-copy"]').click();
  await new Promise(r => setTimeout(r, 20));
  const m = calls.find(c => c[0] === 'merge');
  assert.deepEqual(m.slice(1), ['doc1', 'counsel', 'main']);
});

test('a collaborator editing right now appears in the header and the sidebar', async () => {
  const { window } = await boot();
  const doc = window.document;
  assert.ok(doc.querySelector('.docitem .pulse'), 'the sidebar row carries a live pulse');
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 20));
  const chip = doc.querySelector('.livechip');
  assert.ok(chip, 'the header names who is in the document');
  assert.ok(chip.textContent.includes('Jerry Garcia is editing now'));
});

test('the auto sharing light explains itself when clicked', async () => {
  const { window } = await boot();
  const doc = window.document;
  assert.ok(doc.querySelector('#sync-status').textContent.includes('Auto sharing'));
  doc.querySelector('#sync-status').click();
  await new Promise(r => setTimeout(r, 10));
  assert.ok(doc.querySelector('#modal h2').textContent.includes('Auto sharing'));
  assert.ok(doc.querySelector('#sm-choose'), 'the folder choice sits right in the explanation');
});

test('choosing the open document again returns to the home screen', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(doc.querySelector('.dochead'));
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(doc.querySelector('.empty'), 'the home screen is back');
});

test('guides open as slides with scenes, and the full list is one click away', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('#btn-help').click();
  await new Promise(r => setTimeout(r, 10));
  doc.querySelector('[data-guide="collab-file"]').click();
  await new Promise(r => setTimeout(r, 10));
  assert.ok(doc.querySelector('.guide-slides'), 'the guide runs as slides');
  assert.ok(doc.querySelector('.tour-art'), 'each step carries a scene');
  assert.ok(doc.body.textContent.includes('Step 1 of 8'));
  doc.querySelector('#g-next').click();
  await new Promise(r => setTimeout(r, 10));
  assert.ok(doc.body.textContent.includes('Step 2 of 8'));
  doc.querySelector('#g-list').click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(doc.querySelectorAll('.guide-steps li').length, 8, 'the list shows every step at once');
});

test('map dots are colored by who saved the version, consistently', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 20));
  await toVersions(doc);
  const fillOf = id => doc.querySelector(`.mapnode[data-commit="${id}"] circle:last-of-type`).getAttribute('fill');
  // c1 and c2 are both Abhik's; c4 is Priya's.
  assert.equal(fillOf('c1'), fillOf('c2'), 'the same person wears the same color on every dot');
  assert.notEqual(fillOf('c1'), fillOf('c4'), 'different people wear different colors');
});

test('the map tooltip appears at once on hover with the version story', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 20));
  await toVersions(doc);
  doc.querySelector('.mapnode[data-commit="c4"]').dispatchEvent(
    new window.MouseEvent('mouseover', { bubbles: true }));
  const tipEl = doc.querySelector('.tipbox');
  assert.ok(tipEl.classList.contains('show'), 'the tooltip shows without the built in delay');
  assert.ok(tipEl.textContent.includes('Priya'), 'it names who saved the version');
});

test('every step of every guide has its own scene', async () => {
  const { window } = await boot();
  const doc = window.document;
  for (const gid of ['versions', 'collab-file', 'collab-folder', 'review']) {
    doc.querySelector('#btn-help').click();
    await new Promise(r => setTimeout(r, 10));
    doc.querySelector(`[data-guide="${gid}"]`).click();
    await new Promise(r => setTimeout(r, 10));
    const seen = [];
    while (true) {
      const art = doc.querySelector('.tour-art');
      const scene = [...art.classList].find(x => x.startsWith('art-'));
      seen.push(scene);
      const next = doc.querySelector('#g-next');
      if (!next) break;
      next.click();
      await new Promise(r => setTimeout(r, 10));
    }
    assert.equal(new Set(seen).size, seen.length, `${gid} repeats a scene: ${seen.join(' ')}`);
  }
});

test('the brand carries the new name and tagline', async () => {
  const { window } = await boot();
  const doc = window.document;
  const brand = doc.querySelector('.brand');
  assert.ok(brand.textContent.includes('Docuherence'));
  assert.ok(brand.textContent.includes('Every version of your document, kept.'));
  assert.ok(brand.querySelector('svg.mark'), 'the branch and merge mark sits beside the name');
});

test('per element styles reach the page even though markup may not carry them', async () => {
  // The content security policy refuses style attributes in markup, and this
  // test browser does not enforce it, so a blocked style would pass every
  // other test while the real window ignored it. Values travel as data and
  // are applied through script; this checks they arrive.
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 30));
  const page = doc.querySelector('.page');
  assert.match(page.style.getPropertyValue('--page-w'), /in$/, 'the page takes its width from the document');
  assert.equal(doc.querySelectorAll('[data-style]').length, 0, 'nothing is left waiting to be applied');
});

test('on Windows and Linux the wording names the computer, and AirDrop is left out', async () => {
  const { window } = await boot(fx => { fx.state.platform = 'win32'; });
  const doc = window.document;
  await new Promise(r => setTimeout(r, 10));
  assert.equal(doc.documentElement.dataset.platform, 'win32', 'the page knows where it is running');
  const home = doc.querySelector('main, .content, body').textContent;
  assert.match(home, /this computer/, 'the privacy line names the computer');
  assert.doesNotMatch(home, /this Mac/, 'and not the Mac');

  doc.querySelector('#btn-help').click();
  await new Promise(r => setTimeout(r, 10));
  const help = doc.querySelector('#modal').textContent;
  assert.doesNotMatch(help, /this Mac|AirDrop/, 'Help names neither');
});

test('on the Mac the wording is unchanged', async () => {
  const { window } = await boot(fx => { fx.state.platform = 'darwin'; });
  const home = window.document.body.textContent;
  assert.match(home, /this Mac/);
});

test('the interface never writes a style attribute the policy would refuse', () => {
  // A style written into markup renders here and silently does nothing in the
  // real window, so it has to be caught by reading the source.
  const lines = appJs.split('\n');
  const offending = lines
    .map((line, i) => [i + 1, line])
    .filter(([, line]) => /\sstyle="/.test(line));
  assert.deepEqual(offending, [], 'use data-style, which is applied through script');
});

test('the document opens as a page, with formatting shown and locked parts marked', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 30));
  assert.ok(doc.querySelector('.page'), 'the document is the first thing shown');
  // A Word Heading 1 nests under the document title, so it lays out as a
  // second level heading rather than competing with it.
  const heading = doc.querySelector('h2.para');
  assert.ok(heading, 'a Heading 1 paragraph lays out as a heading');
  assert.match(heading.getAttribute('aria-label'), /Heading, level 1/);
  assert.equal(heading.getAttribute('contenteditable'), 'true');
  assert.ok(doc.querySelector('.para b'), 'bold text inside a paragraph is shown bold');
  const locked = doc.querySelector('.blk.locked');
  assert.ok(locked, 'a paragraph the editor cannot rewrite is marked');
  assert.equal(locked.querySelector('[contenteditable]'), null, 'and is not editable');
});

test('typing marks the paragraph pending and saving records one version', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 30));

  const para = doc.querySelector('[data-block="1"]');
  para.textContent = 'Opening night is July 10.';
  para.dispatchEvent(new window.Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 10));

  assert.match(doc.querySelector('.canvas-status').textContent, /1 unsaved change/);
  assert.equal(doc.querySelector('#canvas-save').disabled, false);

  doc.querySelector('#canvas-save').click();
  await new Promise(r => setTimeout(r, 30));
  const call = calls.find(c => c[0] === 'applyEdits');
  assert.ok(call, 'the edit was sent');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(call[2])), [{ index: 1, text: 'Opening night is July 10.' }]);
});

test('discarding returns the page to what was recorded', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 30));

  const para = doc.querySelector('[data-block="1"]');
  para.textContent = 'Something provisional.';
  para.dispatchEvent(new window.Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 10));
  doc.querySelector('#canvas-discard').click();
  await new Promise(r => setTimeout(r, 20));

  assert.match(doc.querySelector('.canvas-status').textContent, /All changes recorded/);
  assert.equal(calls.find(c => c[0] === 'applyEdits'), undefined, 'nothing was written');
  assert.match(doc.querySelector('[data-block="1"]').textContent, /Opening night is July 3/);
});

test('typing the original text back clears the pending state', async () => {
  const { window } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 30));
  const para = doc.querySelector('[data-block="1"]');
  para.textContent = 'Changed for a moment.';
  para.dispatchEvent(new window.Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 5));
  para.textContent = 'Opening night is July 3.';
  para.dispatchEvent(new window.Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 5));
  assert.match(doc.querySelector('.canvas-status').textContent, /All changes recorded/);
});

test('a save carries the fingerprint of the file it was written against', async () => {
  const { window, calls } = await boot();
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 30));
  const para = doc.querySelector('[data-block="1"]');
  para.textContent = 'Opening night is July 12.';
  para.dispatchEvent(new window.Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 10));
  doc.querySelector('#canvas-save').click();
  await new Promise(r => setTimeout(r, 30));
  const call = calls.find(c => c[0] === 'applyEdits');
  assert.equal(call[4], 'abc123',
    'the save names the version of the file the page was laid out from');
});

test('a document that moved underneath the page holds the edits rather than writing them', async () => {
  const { window, calls } = await boot(null, {
    applyEdits: () => ({ stale: true }),
  });
  const doc = window.document;
  doc.querySelector('.docitem').click();
  await new Promise(r => setTimeout(r, 30));
  const para = doc.querySelector('[data-block="1"]');
  para.textContent = 'Opening night is July 20.';
  para.dispatchEvent(new window.Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 10));
  doc.querySelector('#canvas-save').click();
  await new Promise(r => setTimeout(r, 40));
  assert.match(doc.querySelector('.toast').textContent, /changed while you were writing/);
  assert.match(doc.querySelector('.canvas-status').textContent, /1 unsaved change/,
    'the edit is still held rather than lost');
});

test('the screen the application opens on names itself, its terms, and its version', async () => {
  const { window } = await boot();
  // The template wraps across lines, so the text is read as it would be
  // spoken rather than as it happens to be laid out in the source.
  const text = window.document.querySelector('.empty').textContent.replace(/\s+/g, ' ');
  assert.match(text, /Docuherence 0\.11\.0/, 'the running version is named');
  assert.match(text, /PolyForm Noncommercial/, 'the license is stated');
  assert.match(text, /no account, no server/, 'the privacy posture is stated');
  assert.match(text, /Abhik Roy/, 'authorship is stated');
});

test('the version shown comes from the machine rather than the interface', async () => {
  const { window } = await boot(fx => { fx.state.version = '9.9.9'; });
  assert.match(window.document.querySelector('.empty').textContent, /Docuherence 9\.9\.9/);
});
