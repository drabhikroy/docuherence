// app.js
// The interface. One small state object, functions that turn it into markup,
// and event wiring at the bottom. Every capability call goes through
// window.docuherence, the narrow bridge defined in preload.cjs.
//
// The window has two places. Home is where a person starts something and
// finds their documents. A document, once opened, fills the window: the page
// in the middle, its history and comments in one panel beside it, and a single
// line above the page saying the most useful thing to do next.

/* global docuherence */

const state = {
  documents: [],
  config: {},
  settings: { theme: 'system', colorVision: 'default', author: '' },
  selected: null,        // the open document's id, or null on Home
  detail: null,          // what docuherence.versions returned for it
  panel: 'history',      // which side panel tab is showing
  center: 'page',        // what fills the middle: page, compare, or settle
  compareMode: false,    // choosing two versions to compare
  compareSel: [],
  compareResult: null,
  docHead: null,         // the version the page on screen was laid out from
  query: '',
  expandedId: null,      // the version whose actions are showing
  doc: null,             // the document model behind the page
  docFingerprint: '',
  docLoading: false,
  pending: new Map(),    // paragraph index to edited text, not yet saved
  saving: false,
  who: null,             // who last changed each paragraph, when asked for
  changes: [],           // tracked changes waiting for a decision
  decisions: {},         // the decisions made so far on the settle screen
  showArchived: false,
  drive: null,           // the test drive, when one is under way
  driveOpen: false,      // whether its list of checks is showing
  driveHint: false,      // exploring on one's own, with the next step showing
  homeSort: 'recent',    // Home lists documents by when they changed, or by name
};

const $ = (sel) => document.querySelector(sel);
// Every string that reaches innerHTML passes through esc first. Titles, notes,
// names, and document text are typed by people, including people elsewhere
// whose work arrives in files, and are treated as hostile by default.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- Styles carried in markup -----------------------------------------------
// The content security policy refuses style attributes written into markup,
// since they are a way to inject presentation from outside the stylesheet,
// but it allows styles set through script. So markup carries its per element
// values, such as each person's color or a page's width, in a data-style
// attribute, and they are applied here the moment the element reaches the
// page. The observer runs before the browser next draws, so nothing appears
// unstyled first.
function applyCarriedStyles(root) {
  const found = root.matches?.('[data-style]') ? [root] : [];
  found.push(...(root.querySelectorAll?.('[data-style]') || []));
  for (const el of found) {
    for (const declaration of el.getAttribute('data-style').split(';')) {
      const at = declaration.indexOf(':');
      if (at === -1) continue;
      el.style.setProperty(declaration.slice(0, at).trim(), declaration.slice(at + 1).trim());
    }
    el.removeAttribute('data-style');
  }
}
new MutationObserver((records) => {
  for (const r of records) {
    for (const node of r.addedNodes) if (node.nodeType === 1) applyCarriedStyles(node);
  }
}).observe(document.documentElement, { childList: true, subtree: true });

// A small stroke icon set drawn inline, so buttons carry a picture as well as
// a word. One weight throughout, sized to sit beside the interface text.
const ICONS = {
  add: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  doc: '<path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7z"/><path d="M14 3v4h4"/>',
  newdoc: '<path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7z"/><path d="M14 3v4h4"/><path d="M12 11v6M9 14h6"/>',
  inbox: '<path d="M3 13h5l2 3h4l2-3h5"/><path d="M5 6h14l2 7v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z"/>',
  sample: '<path d="M12 3l2.4 5 5.6.8-4 3.9.9 5.5L12 15.6 7.1 18.2l.9-5.5-4-3.9 5.6-.8z"/>',
  open: '<path d="M7 17 17 7"/><path d="M9 7h8v8"/>',
  compare: '<rect x="3" y="5" width="7" height="14" rx="1.5"/><rect x="14" y="5" width="7" height="14" rx="1.5"/>',
  send: '<path d="M4 12 20 4l-4 16-4-6z"/><path d="m12 14 8-10"/>',
  branch: '<circle cx="7" cy="6" r="2.4"/><circle cx="7" cy="18" r="2.4"/><circle cx="17" cy="9" r="2.4"/><path d="M7 8.4v7.2M17 11.4c0 3-4 3.4-7 4"/>',
  merge: '<circle cx="7" cy="6" r="2.4"/><circle cx="7" cy="18" r="2.4"/><circle cx="17" cy="12" r="2.4"/><path d="M7 8.4c0 4.5 5 3.6 7.6 3.6M7 15.6V8.4"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.8 2.1c-.8.5-1.3 1-1.3 1.9"/><circle cx="12" cy="16.6" r=".5"/>',
  import: '<path d="M12 4v11"/><path d="m8 11 4 4 4-4"/><path d="M5 19h14"/>',
  home: '<path d="M4 11 12 4l8 7"/><path d="M6 10v9h12v-9"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.4"/><path d="M16 14.2c2.8.3 5 2.6 5 5.8"/>',
  note: '<path d="M5 4h14v12l-4 4H5z"/><path d="M15 20v-4h4"/><path d="M8 9h8M8 13h5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  who: '<circle cx="12" cy="8" r="3.4"/><path d="M5 20c0-3.9 3.1-7 7-7s7 3.1 7 7"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  undo: '<path d="M9 7 4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 0 12h-2"/>',
  back: '<path d="M15 5 8 12l7 7"/>',
  folder: '<path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>',
  shield: '<path d="M12 3 5 6v5c0 4.4 3 8.3 7 10 4-1.7 7-5.6 7-10V6z"/><path d="m9 12 2 2 4-4"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
};

function icon(name) {
  return `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

// Stream palettes, one set per color vision setting and per theme. These
// values come from standards/color.mjs, which is where they are solved and
// where the audit checks them; editing them here would put the interface out
// of step with the check that clears it.
const LANE_SETS = {
  dark_standard: ["#0072b2","#e69f00","#009e73","#cc79a7","#56b4e9","#d55e00","#8a7500"],
  dark_deuteranopia: ["#0072b2","#e69f00","#56b4e9","#9a6a00","#00486e","#f2c14e","#6d5200"],
  dark_protanopia: ["#006fb2","#f0a500","#63b6e8","#8a6b1f","#003f60","#ffd166","#5c4a14"],
  dark_tritanopia: ["#e63107","#16f182","#ff8675","#08b56a","#935f57","#017b41","#dec5b6"],
  dark_monochromacy: ["#6a6a6a","#c0c0c0","#949494","#eeeeee","#7f7f7f","#d7d7d7","#aaaaaa"],
  light_standard: ["#0290df","#bd8205","#0aa176","#b80082","#04628b","#9e4505","#4b3f02"],
  light_deuteranopia: ["#0290df","#bd8205","#04628b","#7c5501","#00314d","#473506","#817a6a"],
  light_protanopia: ["#018fe3","#bd8207","#006591","#7a5b01","#013450","#4b3702","#837d6d"],
  light_tritanopia: ["#e63107","#05a054","#9e0102","#00663a","#55120b","#02381b","#b48364"],
  light_monochromacy: ["#242424","#636363","#424242","#868686","#333333","#747474","#525252"],};

// The set in force right now. Streams are colored differently on paper than
// on a dark field because a color solved against one background falls below
// the contrast a meaningful graphic needs against the other.
function lanePalette() {
  const root = document.documentElement;
  const theme = root.dataset.theme === 'light' ? 'light' : 'dark';
  const mode = root.dataset.cv && root.dataset.cv !== 'default' ? root.dataset.cv : 'standard';
  return LANE_SETS[`${theme}_${mode}`] || LANE_SETS[`${theme}_standard`];
}

// The primary button carries the name of the editor the person actually uses.
// With no choice made the system default opens the document, and that may be
// any of several programs, so naming Word would often be untrue.
function editorName() {
  const id = state.settings.editor;
  const found = (state.editors || []).find(e => e.id === id);
  return found ? found.name.replace('Microsoft ', '') : 'your editor';
}

// ---- Words a person reads ----------------------------------------------------
// The engine keeps branches and stored labels; the interface shows plainer
// words. Versions read as Version 1, 2, 3, published versions as Milestones,
// and branches as copies named for their owner.

// The number shown for a version is its depth along its own line of descent,
// following first parents. The ancestry travels with the version, so every
// machine computes the same number whatever other work it holds. Two copies
// can each have a Version 4; the copy name beside it tells them apart. Depths
// are worked out once per version and remembered, so a long history costs one
// pass rather than one walk per version.
let displayNumbers = new Map();

function numberVersions(det) {
  displayNumbers = new Map();
  if (!det || !det.commits) return;
  const byId = new Map(det.commits.map(c => [c.id, c]));
  for (const c of det.commits) {
    if (displayNumbers.has(c.id)) continue;
    // Walk back to a version whose number is known, then count forward.
    const line = [];
    const guard = new Set();
    let id = c.id;
    while (id && byId.has(id) && !displayNumbers.has(id) && !guard.has(id)) {
      guard.add(id);
      line.push(id);
      // The first parent is the line the version was saved on. A combine has
      // a second parent, the work that came in, and following that one would
      // count somebody else's saves as this person's.
      id = (byId.get(id).parents || [])[0];
    }
    let n = id && displayNumbers.has(id) ? displayNumbers.get(id) : 0;
    for (let i = line.length - 1; i >= 0; i--) displayNumbers.set(line[i], ++n);
  }
}

function prettyLabel(c) {
  if (!c) return '';
  const major = /^v(\d+)\.0$/.exec(c.label);
  if (c.published || major) return `Milestone ${major ? major[1] : ''}`.trim();
  const n = displayNumbers.get(c.id);
  if (n) return `Version ${n}`;
  const stored = /^v0\.0\.(\d+)$/.exec(c.label);
  return stored ? `Version ${stored[1]}` : c.label;
}

function titleCase(slug) {
  return slug.split(/[-_]+/).filter(Boolean)
    .map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
}

// Turns an internal branch name into plain words: main is Main,
// jerry-garcia/main is Jerry Garcia's copy, review-acme is Review copy:
// Acme, abhik-parallel is a side copy, and anything typed by hand reads in
// title case.
function displayBranch(name, selfAuthor = '') {
  if (name === 'main') return 'Main';
  // A name carrying a date is a copy the application set aside for itself
  // when two lines of work met. The date is shown as a date.
  const at = name.indexOf('@');
  if (at > 0) {
    const stamp = name.slice(at + 1);
    const d = new Date(stamp.replace(/-/g, '/'));
    const when = isNaN(d) ? stamp : d.toLocaleDateString(undefined,
      { day: 'numeric', month: 'short', year: 'numeric' });
    return `${displayBranch(name.slice(0, at), selfAuthor)} as it was on ${when}`;
  }
  if (name.includes('/')) {
    // The label carries the copy's own name as well as its owner, so two of
    // someone's copies can be told apart.
    const owner = name.slice(0, name.indexOf('/'));
    const rest = name.slice(name.indexOf('/') + 1).replace(/-/g, ' ').trim();
    const who = `${titleCase(owner)}'s copy`;
    // A copy carrying the default name adds nothing by repeating it, so
    // Jerry Garcia's copy: Main becomes Jerry Garcia's copy.
    return rest && rest !== 'main' ? `${who}: ${titleCase(rest)}` : who;
  }
  if (name.startsWith('review-')) return `Review copy: ${titleCase(name.slice(7).replace(/-\d+$/, ''))}`;
  const selfSlug = (selfAuthor || '').toLowerCase().replace(/[^\w-]+/g, '-');
  if (/-parallel(-\d+)?$/.test(name)) {
    const owner = name.replace(/-parallel(-\d+)?$/, '');
    return owner === selfSlug ? 'Your side copy' : `${titleCase(owner)}'s side copy`;
  }
  return titleCase(name);
}

// Long names are shortened with a mark that says so, rather than stopping mid
// word and leaving the reader to guess.
function fitLabel(s, max = 20) {
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
}

// One color per person, everywhere. The color comes from a stable hash of
// the name, so the same collaborator wears the same color across documents,
// sessions, and machines with no registry to keep in step, and the palette
// follows the active color vision setting and theme.
// Each person keeps one color for the whole session. A name starts from the
// color its letters point to, and moves on to the next free one if someone
// already holds it, so two people are never the same color until the palette
// runs out. The marks beside paragraphs depend on that.
const colorOf = new Map();
function authorColor(name) {
  const palette = lanePalette();
  const s = String(name || '?').toLowerCase().trim();
  if (!colorOf.has(s)) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = (((h << 5) + h) + s.charCodeAt(i)) >>> 0;
    const taken = new Set(colorOf.values());
    let k = h % palette.length;
    for (let n = 0; n < palette.length && taken.has(k); n++) k = (k + 1) % palette.length;
    colorOf.set(s, k);
  }
  return palette[colorOf.get(s)];
}

// Two letter initials for the small marks beside versions and comments.
function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  return ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase();
}

function avatar(name, small = false) {
  return `<span class="avatar${small ? ' small' : ''}" data-style="--lane:${authorColor(name)}" aria-hidden="true">${esc(initials(name))}</span>`;
}

// The person's own name reads as You, so a list of who did what reads the way
// it would be said aloud.
function personName(name) {
  return name && name === state.settings.author ? 'You' : (name || 'Someone');
}

// Branch colors are assigned by sorted name so the same copy keeps the same
// color across sessions and across every collaborator's machine.
function laneFor(branch, branches) {
  const palette = lanePalette();
  const names = Object.keys(branches || {}).sort();
  return palette[Math.max(0, names.indexOf(branch)) % palette.length];
}

// Times read as people speak: just now, minutes, hours, days, then a plain
// date once the difference stops being conversational. Whole units are
// counted down rather than rounded, so ninety minutes reads as one hour ago
// rather than two. A time slightly in the future, from a colleague whose clock
// runs ahead, reads as just now rather than as a negative age.
function relTime(ts) {
  const d = Date.now() - ts;
  const min = Math.floor(d / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} hr ago`;
  const days = Math.floor(h / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return new Date(ts).toLocaleDateString();
}

// The full moment, for when someone needs to say when rather than how long ago.
function stamp(ts) {
  return new Date(ts).toLocaleString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

// The day headers people think in: Today, Yesterday, then a plain date.
function dayLabel(ts) {
  const d = new Date(ts); const now = new Date();
  const strip = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((strip(now) - strip(d)) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---- Theme -------------------------------------------------------------------

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

// Theme resolution happens here and nowhere else. System mode reads the
// media query live, so switching the system appearance restyles the
// application without a relaunch.
function applyTheme() {
  const mode = state.settings.theme === 'system'
    ? (darkQuery.matches ? 'dark' : 'light')
    : state.settings.theme;
  document.documentElement.dataset.theme = mode;
  document.documentElement.dataset.cv = state.settings.colorVision || 'default';
  document.documentElement.dataset.textSize = state.settings.textSize || 'standard';
}
darkQuery.addEventListener('change', applyTheme);

// The version the application is running, filled in at startup from the main
// process, so no screen can name a release other than the one running.
let APP_VERSION = '';
// The platform, reported by the main process. Until it arrives, the wording
// is the Mac's.
let PLATFORM = 'darwin';

// The wording names the Mac. On Windows and Linux the same sentences name the
// computer instead, and AirDrop, which works only between Apple devices, is
// left out with the list around it kept grammatical.
function forThisMachine(text) {
  if (PLATFORM === 'darwin') return text;
  return String(text)
    .replace(/\byour own Mac\b/g, 'your own computer')
    .replace(/\bthis Mac\b/g, 'this computer')
    .replace(/\byour Mac\b/g, 'your computer')
    .replace(/AirDrop, email, or /g, 'email or ')
    .replace(/AirDrop, /g, '');
}

// ---- Loading -----------------------------------------------------------------

async function refresh() {
  const s = await docuherence.state();
  state.documents = s.documents;
  state.config = s.config;
  state.settings = s.settings;
  state.watching = s.watching || [];
  state.activity = s.activity || [];
  noteDrive(s.drive || null);
  if (!state.editors) state.editors = await docuherence.listEditors().catch(() => []);
  if (!APP_VERSION) APP_VERSION = s.version || '';
  if (s.platform && s.platform !== PLATFORM) {
    PLATFORM = s.platform;
    document.documentElement.dataset.platform = PLATFORM;
  }
  if (state.selected && !state.documents.find(d => d.id === state.selected)) {
    state.selected = null;
    state.detail = null;
  }
  if (state.selected) state.detail = await docuherence.versions(state.selected);
  numberVersions(state.detail);
  applyTheme();
  render();

  // The page catches up when the version underneath it has moved, for
  // instance because a collaborator's work arrived. Not while there is unsaved
  // typing on the page: arriving work never replaces a file holding unsaved
  // work, so the file on disk has not moved either.
  if (state.selected && state.detail && !state.pending.size) {
    const head = state.detail.branches[state.detail.head];
    if (head && head !== state.docHead) await loadDocument();
  }
}

// ---- What arrived while you were away ---------------------------------------
// Collaborators' work can arrive by itself, so a paragraph can change between
// one reading and the next. The next step line reports when that has happened
// and offers each arriving version under its author's name.

// The versions that arrived since this person last read the document, found
// by walking back from the latest. Null if there is nothing new, if all of it
// is their own work, or if the version they last read is no longer on the
// same line, in which case there is no honest answer to give.
function arrivedSince(det) {
  const seenId = (state.settings.seen || {})[state.selected];
  const headId = det.branches[det.head];
  if (!seenId || !headId || seenId === headId) return null;
  const byId = Object.fromEntries(det.commits.map(c => [c.id, c]));
  if (!byId[seenId]) return null;
  const chain = [];
  let id = headId;
  while (id && byId[id] && id !== seenId) {
    chain.push(byId[id]);
    id = (byId[id].parents || [])[0];
  }
  if (id !== seenId) return null;
  const mine = state.settings.author;
  const authors = [...new Set(chain.map(c => c.author).filter(a => a && a !== mine))];
  // Work that was all this person's own is not news to them.
  if (!authors.length) return null;
  // Oldest first, the order it was written and will be read in. Only other
  // people's versions are counted, since this person's own are not news.
  const theirs = chain.filter(c => c.author && c.author !== mine).length;
  return { fromId: seenId, versions: theirs, authors, chain: chain.reverse() };
}

// Records that this person has now read the version in front of them. Kept in
// settings rather than in the document, because it is a fact about this reader
// and not about the work.
async function markSeen(det) {
  const headId = det && det.branches[det.head];
  if (!headId) return;
  const seen = { ...(state.settings.seen || {}) };
  if (seen[state.selected] === headId) return;
  seen[state.selected] = headId;
  state.settings = await docuherence.setSettings({ ...state.settings, seen });
}

// Opens a document, and is also how the window catches up after something
// happens to the one already open. Catching up keeps the text the person is
// in the middle of typing and what they are looking at; opening starts afresh.
async function select(docId, { keepPending = false } = {}) {
  // Going somewhere else ends Show me, unless Show me is the one going there.
  if (walk && !walkBusy) stopWalk();
  const staying = keepPending && docId === state.selected;
  state.selected = docId;
  if (!staying) {
    state.center = 'page';
    state.compareMode = false;
    state.compareSel = [];
    state.compareResult = null;
    state.expandedId = null;
    state.doc = null;
    state.docHead = null;
    state.pending = new Map();
    state.who = null;
    state.decisions = {};
  }
  state.detail = await docuherence.versions(docId);
  numberVersions(state.detail);
  // A document opened for the first time has nothing to report. Without this
  // it would announce its entire history as new work.
  if (!(state.settings.seen || {})[docId]) await markSeen(state.detail);
  render();
  await loadChanges();
  loadDocument({ keepPending: staying });
}

// The tracked changes waiting for a decision in the copy being read. They
// shape the next step line and the settle screen, so they are read whenever
// the document is.
async function loadChanges() {
  if (!state.selected) { state.changes = []; return; }
  const forDoc = state.selected;
  try {
    const changes = await docuherence.pendingChanges(forDoc);
    if (state.selected === forDoc) state.changes = Array.isArray(changes) ? changes : [];
  } catch {
    state.changes = [];
  }
}

// ---- Rendering ---------------------------------------------------------------

function render() {
  const who = $('#whoami');
  if (who) {
    const name = state.settings.author;
    who.innerHTML = name ? `${avatar(name, true)}<span>${esc(name)}</span>` : `${icon('who')}<span>Add your name</span>`;
    who.classList.toggle('unnamed', !name);
  }
  const sync = $('#btn-sync');
  if (sync) {
    const on = !!state.config.syncFolder;
    // An icon with a dot, like the other round buttons beside it: green when
    // a shared folder is on, hollow when it is off. Its name says which.
    sync.innerHTML = `${icon('folder')}<span class="sync-dot${on ? ' on' : ''}" aria-hidden="true"></span>`;
    sync.setAttribute('aria-label', on ? 'Shared folder on' : 'Shared folder off');
    sync.title = on
      ? `Work travels by itself through ${state.config.syncFolder}. Press to see or change this.`
      : 'Press to learn how a shared folder lets work travel by itself';
  }
  document.body.dataset.view = state.selected ? 'document' : 'home';
  $('#btn-homenav')?.toggleAttribute('aria-current', !state.selected);
  renderMain();
}

// What each document's card or row says about it, in one line: who changed
// it last and when, or that someone is editing it right now.
function docLine(d) {
  const busy = (state.activity || []).find(p => p.docId === d.id);
  if (busy) return `<span class="pulse" aria-hidden="true"></span>${esc(busy.author)} is editing now`;
  if (!d.latest) return 'No versions yet';
  return `${esc(personName(d.latest.author))} saved ${esc(relTime(d.latest.ts))}`;
}

function visibleDocuments() {
  const q = state.query.toLowerCase();
  return state.documents.filter(d => !q || d.title.toLowerCase().includes(q) || (d.preview || '').toLowerCase().includes(q));
}

function renderMain() {
  const main = $('#main');
  // Choosing a version repaints the document view, which rebuilds the map and
  // would lose how far along it the reader had scrolled.
  const wrap = document.querySelector('.mapwrap');
  const wasAt = wrap ? wrap.scrollLeft : null;
  main.innerHTML = state.selected && state.detail ? documentView() : homeView();
  setTimeout(placeBeacon, 0);
  if (wasAt !== null) {
    const now = document.querySelector('.mapwrap');
    if (now) {
      now.scrollLeft = wasAt;
      requestAnimationFrame(() => { const later = document.querySelector('.mapwrap'); if (later) later.scrollLeft = wasAt; });
    }
  }
}

// ---- Home --------------------------------------------------------------------
// Home answers two questions in order: what would you like to do, and where
// is the document you were working on. The ways to start are always the first
// row. Documents follow as rows, each saying who touched it last and whether
// anything is waiting.

const START_CARDS = [
  { id: 'start-add', icon: 'doc', title: 'Bring in a Word file', text: 'Any .docx on your computer. Your file is never changed.' },
  { id: 'start-new', icon: 'newdoc', title: 'Start a blank one', text: 'A fresh page, kept from its very first save.' },
  { id: 'start-receive', icon: 'inbox', title: 'Open what someone sent', text: 'A .docu file with a colleague’s work inside.' },
  { id: 'start-sample', icon: 'sample', title: 'Practice with Jerry', text: 'Try everything with a made up colleague, safely.' },
];

function greeting() {
  const h = new Date().getHours();
  const part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const first = (state.settings.author || '').split(/\s+/)[0];
  return first ? `${part}, ${esc(first)}` : 'Welcome to Docuherence';
}

// How a document begins, without its title when it begins with it, since
// the title is already beside it.
function openingOf(d) {
  const p = (d.preview || '').trim();
  const t = (d.title || '').trim();
  const parts = p.split(' \u00b7 ');
  return parts.length > 1 && parts[0].toLowerCase() === t.toLowerCase() ? parts.slice(1).join(' \u00b7 ') : p;
}

function shortDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(thisYear ? {} : { year: 'numeric' }) });
}

// Documents fall under when they last changed, the way people remember work:
// today, yesterday, this week, this month, before that.
function whenGroup(ts) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 864e5;
  if (!ts) return 'Older';
  if (ts >= today) return 'Today';
  if (ts >= today - day) return 'Yesterday';
  if (ts >= today - 6 * day) return 'Earlier this week';
  if (ts >= today - 29 * day) return 'Earlier this month';
  return 'Older';
}

// One document as a row: its title, how it begins, and who touched it last.
// Two documents with one title are told apart by the day each came in and by
// their opening words, which a title alone cannot do.
function docRow(d, sameName, sameDay) {
  const notes = [];
  const others = (d.branches || []).filter(b => b !== d.branch && !b.includes('@')).length;
  if (others) notes.push(`<span class="tag">${plural(others, 'other copy', 'other copies')}</span>`);
  if (d.collection) notes.push(`<span class="tag quiet">${esc(d.collection)}</span>`);
  if (d.archived) notes.push('<span class="tag quiet">Archived</span>');
  const opening = openingOf(d);
  return `<button class="docrow" data-doc="${esc(d.id)}">
    <span class="docrow-icon" aria-hidden="true">${icon('doc')}</span>
    <span class="docrow-main">
      <span class="t">${esc(d.title)}${sameName && d.created ? `<span class="tag quiet">Added ${esc(shortDate(d.created))}${sameDay ? `, ${esc(new Date(d.created).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))}` : ''}</span>` : ''}</span>
      <span class="p">${opening ? esc(opening) : '<i>An empty page</i>'}</span>
    </span>
    <span class="docrow-side">
      <span class="m">${docLine(d)}</span>
      <span class="n">${plural(d.versions || 0, 'version')} kept${notes.length ? ' ' + notes.join('') : ''}</span>
    </span>
  </button>`;
}

function docList(docs) {
  const names = new Map();
  for (const d of state.documents.filter(x => !x.practice)) {
    const k = d.title.trim().toLowerCase();
    names.set(k, (names.get(k) || 0) + 1);
  }
  const same = (d) => names.get(d.title.trim().toLowerCase()) > 1;
  // Same name and added the same day: the time tells them apart too.
  const days = new Map();
  for (const d of state.documents.filter(x => !x.practice)) {
    const k = `${d.title.trim().toLowerCase()}|${shortDate(d.created)}`;
    days.set(k, (days.get(k) || 0) + 1);
  }
  const sameDay = (d) => days.get(`${d.title.trim().toLowerCase()}|${shortDate(d.created)}`) > 1;
  if (state.homeSort === 'name') {
    const sorted = [...docs].sort((a, b) => a.title.localeCompare(b.title) || (b.latest?.ts || 0) - (a.latest?.ts || 0));
    return `<div class="doc-list">${sorted.map(d => docRow(d, same(d), sameDay(d))).join('')}</div>`;
  }
  const sorted = [...docs].sort((a, b) => (b.latest?.ts || 0) - (a.latest?.ts || 0));
  const groups = [];
  for (const d of sorted) {
    const g = whenGroup(d.latest?.ts);
    if (!groups.length || groups[groups.length - 1].name !== g) groups.push({ name: g, docs: [] });
    groups[groups.length - 1].docs.push(d);
  }
  return groups.map(g => `<h3 class="when-head">${g.name}</h3>
    <div class="doc-list">${g.docs.map(d => docRow(d, same(d), sameDay(d))).join('')}</div>`).join('');
}

// A small picture for the top of Home: two pages, one line on each in the
// two people's colors, meeting in one line on a third. It is what Docuherence
// does, said without words, and it is decoration only.
const HOME_ART = `<svg class="home-art" viewBox="0 0 220 150" aria-hidden="true">
  <g class="sheet back"><rect x="8" y="22" width="70" height="92" rx="8"/><path d="M20 44h40M20 56h30M20 68h44"/><path class="lane-a" d="M20 84h40"/></g>
  <g class="sheet back"><rect x="142" y="22" width="70" height="92" rx="8"/><path d="M154 44h40M154 56h30M154 68h44"/><path class="lane-b" d="M154 84h40"/></g>
  <path class="flow lane-a" d="M78 84c18 0 22 18 32 18"/><path class="flow lane-b" d="M142 84c-18 0-22 18-32 18"/>
  <g class="sheet front"><rect x="72" y="40" width="76" height="102" rx="9"/><path d="M85 62h44M85 74h34M85 86h48"/><path class="lane-a" d="M85 102h22"/><path class="lane-b" d="M107 102h24"/><path d="M85 118h40"/></g>
</svg>`;

function homeView() {
  const docs = visibleDocuments();
  const own = docs.filter(d => !d.practice);
  const active = own.filter(d => !d.archived);
  const archived = own.filter(d => d.archived);
  const any = state.documents.some(d => !d.practice);
  const first = !any;
  const d = state.drive;
  const practicing = d && d.stage !== 'done' && state.documents.some(x => x.id === d.docId);
  const cards = START_CARDS.map(c => {
    const live = c.id === 'start-sample' && practicing;
    return `<button class="startcard" id="${c.id}">
      <span class="startcard-icon" aria-hidden="true">${icon(c.icon)}</span>
      <span class="startcard-title">${live ? 'Carry on practicing' : c.title}</span>
      <span class="startcard-text">${live ? `Step ${DRIVE_STEPS[d.stage].n} of 6 with Jerry.` : forThisMachine(c.text)}</span>
    </button>`;
  }).join('');
  // The document worked on most recently, offered first, since picking up
  // where one left off is what most visits are for.
  const latest = !state.query && [...active].sort((a, b) => (b.latest?.ts || 0) - (a.latest?.ts || 0))[0];
  const resume = latest ? `<button class="resume" data-doc="${esc(latest.id)}">
      <span class="resume-label">Pick up where you left off</span>
      <span class="resume-title">${esc(latest.title)}</span>
      <span class="resume-open">${openingOf(latest) ? esc(openingOf(latest)) : 'An empty page'}</span>
      <span class="resume-meta">${docLine(latest)}<span class="resume-go">${icon('open')}Open</span></span>
    </button>` : '';
  // While searching, the results come first and the welcome steps aside.
  if (state.query) {
    return `<section class="home">
      <div class="section-row"><h2 class="section-title">Documents matching “${esc(state.query)}”</h2>
        <span class="spacer"></span><button class="btn quiet small" id="clear-search">${icon('close')}Clear the search</button></div>
      ${active.length ? docList(active) : `<p class="empty-note">No document matches “${esc(state.query)}”. Try fewer letters, or a word from inside the document.</p>`}
    </section>`;
  }
  return `<section class="home${first ? ' first' : ''}">
    <header class="hero">
      <div class="hero-text">
        <h1>${greeting()}</h1>
        <p class="lead">${first
          ? forThisMachine('Docuherence keeps every save of your Word documents, on this Mac. When other people work on the same document, their work comes back beside yours, and nothing is ever lost.')
          : 'Every save is kept, and nothing anyone writes is ever lost.'}</p>
      </div>
      ${HOME_ART}
    </header>
    ${resume}
    <h2 class="section-title">${any ? 'Start something new' : 'How would you like to begin?'}</h2>
    <div class="start-cards">${cards}</div>
    ${first ? howItWorks() : ''}
    ${any ? `<div class="home-docs">
      <div class="section-row">
        <h2 class="section-title">Your documents</h2>
        <span class="spacer"></span>
        <div class="seg" role="group" aria-label="Order documents by">
          <button class="btn quiet small" data-sort="recent" aria-pressed="${state.homeSort === 'recent'}">Most recent</button>
          <button class="btn quiet small" data-sort="name" aria-pressed="${state.homeSort === 'name'}">A to Z</button>
        </div>
      </div>
      ${active.length ? docList(active)
        : `<p class="empty-note">${state.query ? `No document matches “${esc(state.query)}”.` : 'Every document is archived.'}</p>`}
      <p class="list-foot">
        ${archived.length ? `<button class="btn quiet small" id="toggle-archived" aria-pressed="${state.showArchived}">${state.showArchived ? 'Hide archived' : `Show archived (${archived.length})`}</button>` : ''}
        <button class="btn quiet small" id="open-removed">${icon('trash')}Recently removed</button>
      </p>
      ${state.showArchived && archived.length ? `<h3 class="when-head">Archived</h3>${docList(archived)}` : ''}
    </div>` : ''}
    <footer class="home-foot">
      <div class="together">
        <span class="together-icon" aria-hidden="true">${icon('people')}</span>
        <div>
          <b>Working with other people</b>
          <p>${state.config.syncFolder
            ? 'Your shared folder is on, so work travels to and from your colleagues by itself.'
            : 'Send a document as one file, or set up a shared folder so work travels by itself.'}</p>
        </div>
        <button class="btn" id="home-together">${state.config.syncFolder ? 'See the shared folder' : 'How it works'}</button>
      </div>
      <p class="foot-links">${any ? '' : `<button class="btn quiet small" id="open-removed">${icon('trash')}Recently removed</button>`}<button class="btn quiet small" id="open-check">${icon('shield')}Check that Docuherence works</button></p>
      <p class="colophon">Docuherence ${esc(APP_VERSION)} Beta. ${forThisMachine('Everything stays on this Mac')}: no account, no server, and no network code. Made by Abhik Roy and shared under the PolyForm Noncommercial License 1.0.0.</p>
    </footer>
  </section>`;
}

// Three pictures and three sentences, shown on Home only until the first
// document exists.
function howItWorks() {
  return `<div class="how">
    <h2 class="section-title">How it works</h2>
    <ol class="how-steps">
      <li><span class="how-art" aria-hidden="true">${tourArt('addcard')}</span><b>Bring a document in.</b><span>Your Word file is copied in and kept. The original stays where it is.</span></li>
      <li><span class="how-art" aria-hidden="true">${tourArt('autosave')}</span><b>Write as you always do.</b><span>Every time you save, a version is kept. You can look back at any of them.</span></li>
      <li><span class="how-art" aria-hidden="true">${tourArt('threads')}</span><b>Work with others safely.</b><span>Their changes come back beside yours, with their name on each one.</span></li>
    </ol>
  </div>`;
}

// ---- An open document --------------------------------------------------------
// The title and the three things people do most (edit, send, and everything
// else), then the next step line, then the page with its panel beside it.

function documentView() {
  const det = state.detail;
  const editing = (state.watching || []).includes(state.selected);
  return `<div class="docview">
    <header class="dochead">
      <div class="ident">
        <h1>${esc(det.meta.title)}</h1>
        <div class="sub">${docStatus(det)}${editing ? `<span class="badge live">Open in ${esc(editorName())}</span>` : ''}</div>
      </div>
      <div class="actions">
        <div class="split">
          <button class="btn primary" id="a-open">${icon('edit')}${state.settings.editor ? `Edit in ${esc(editorName())}` : 'Edit in your editor'}</button>
          <button class="btn primary split-tail" id="a-open-with" aria-label="Choose which app opens documents" title="Choose which app opens documents">${'▾'}</button>
        </div>
        <button class="btn" id="a-share" title="Save this document with its whole history as one file to send">${icon('send')}Send to someone</button>
        <button class="btn quiet" id="a-more" title="Everything else you can do with this document">${icon('more')}More</button>
      </div>
    </header>
    ${driveStrip()}
    ${nextStep(det)}
    <div class="docbody">
      <section class="center" aria-label="${state.center === 'page' ? 'The document' : state.center === 'settle' ? 'Changes waiting for a decision' : 'What changed'}">
        ${state.center === 'compare' && state.compareResult ? renderCompare(det)
          : state.center === 'settle' ? renderSettle()
          : renderDocument()}
      </section>
      <aside class="panel" aria-label="History and comments">
        <div class="panel-tabs" role="tablist" aria-label="Beside the document">
          ${panelTab('history', 'History', 'clock')}
          ${panelTab('comments', 'Comments', 'note', commentCount(det))}
          ${panelTab('people', 'People', 'people', waitingCopies(det).length)}
        </div>
        <div class="panel-body" id="panel-body">${renderPanel(det)}</div>
      </aside>
    </div>
  </div>`;
}

function panelTab(id, label, glyph, count = 0) {
  const on = state.panel === id;
  return `<button class="ptab${on ? ' on' : ''}" role="tab" aria-selected="${on}" data-panel="${id}">${icon(glyph)}${label}${count ? `<span class="count">${count}</span>` : ''}</button>`;
}

function commentCount(det) {
  const extras = det.extras || { tasks: [], discussions: [] };
  return extras.discussions.length + extras.tasks.filter(t => !t.done).length;
}

// One line saying where this document stands, in the words a person would use:
// which version is on the page, who saved it, and which copy it is when there
// is more than one.
function docStatus(det) {
  const headId = det.branches[det.head];
  const showing = det.commits.find(c => c.id === headId);
  const parts = [];
  if (!showing) {
    parts.push('<span>No versions kept yet</span>');
  } else {
    parts.push(`<span><b>${esc(prettyLabel(showing))}</b>, saved by ${esc(personName(showing.author).replace(/^You$/, 'you'))} `
      + `<span title="${esc(stamp(showing.ts))}">${esc(relTime(showing.ts))}</span></span>`);
  }
  if (Object.keys(det.branches).length > 1) {
    parts.push(`<button class="branch-pill" id="branch-pill" title="See or switch between copies of this document">
      <span class="lane" data-style="background:${laneFor(det.head, det.branches)}"></span>
      ${esc(displayBranch(det.head, state.settings.author))}</button>`);
  }
  for (const p of (state.activity || []).filter(x => x.docId === state.selected)) {
    parts.push(`<span class="livechip"><span class="pulse" aria-hidden="true"></span>${esc(p.author)} is editing now</span>`);
  }
  return parts.join('');
}

// ---- What other copies hold ----------------------------------------------------
// Every version reachable from a copy's latest, walking back through parents.
function reachable(det, fromId) {
  const byId = Object.fromEntries(det.commits.map(c => [c.id, c]));
  const seen = new Set();
  const walk = [fromId];
  while (walk.length) {
    const id = walk.pop();
    if (!id || seen.has(id) || !byId[id]) continue;
    seen.add(id);
    walk.push(...(byId[id].parents || []));
  }
  return seen;
}

// Copies holding versions the copy on the page does not have yet: work that
// is waiting to be combined. Copies the application set aside for itself are
// left out, since they hold nothing a person needs to act on.
function waitingCopies(det) {
  const mine = reachable(det, det.branches[det.head]);
  const byId = Object.fromEntries(det.commits.map(c => [c.id, c]));
  const out = [];
  for (const [name, head] of Object.entries(det.branches)) {
    if (name === det.head || name.includes('@')) continue;
    const theirs = [...reachable(det, head)].filter(id => !mine.has(id)).map(id => byId[id]);
    if (!theirs.length) continue;
    const authors = [...new Set(theirs.map(c => c.author).filter(Boolean))];
    out.push({ name, head, count: theirs.length, authors, newest: Math.max(...theirs.map(c => c.ts || 0)) });
  }
  return out.sort((a, b) => b.newest - a.newest);
}

// ---- The next step ---------------------------------------------------------------
// One line above the page with the single most useful thing to do now, and a
// button that does it. Only one is ever shown, chosen in order of what would
// cost the person most to miss: their name, then changes waiting for a
// decision, then a colleague's work waiting to be combined, then work that
// arrived since they last looked, and otherwise a reminder of how the
// document is kept.
function nextStep(det) {
  if (state.center !== 'page') return '';
  let glyph = 'check', text = '', action = '';
  const waiting = waitingCopies(det);
  const fresh = arrivedSince(det);
  const changes = state.changes || [];
  if (!state.settings.author) {
    glyph = 'who';
    text = 'Add your name, so everyone can tell which changes are yours.';
    action = '<button class="btn small primary" data-next="name">Add my name</button>';
  } else if (changes.length) {
    // Named for whoever proposed the changes, which in a combine is the
    // colleague whose work came in, not the person deciding.
    const proposers = changes.flatMap(g => (g.proposedBy.length ? g.proposedBy : g.authors));
    const others = proposers.filter(a => a !== state.settings.author);
    const who = [...new Set(others.length ? others : proposers)].map(personName);
    glyph = 'merge';
    text = `${plural(changes.length, 'change')} from ${esc(listWords(who))} ${changes.length === 1 ? 'is' : 'are'} waiting for you to decide.`;
    action = '<button class="btn small primary" data-next="settle">Decide now</button>';
  } else if (waiting.length) {
    const w = waiting[0];
    const who = listWords(w.authors.map(personName));
    glyph = 'people';
    // Said once, with the copy as the subject, so the owner's name is not
    // repeated: Jerry Garcia's copy has 1 version that is not in yours yet.
    text = `${esc(displayBranch(w.name, state.settings.author))} has ${plural(w.count, 'version')} that ${w.count === 1 ? 'is' : 'are'} not in this one yet.`;
    action = `<button class="btn small" data-next="look" data-branch="${esc(w.name)}">Look first</button>`
      + `<button class="btn small primary" data-next="combine" data-branch="${esc(w.name)}">${icon('merge')}Combine it in</button>`;
  } else if (fresh) {
    glyph = 'clock';
    text = `${esc(listWords(fresh.authors))} changed this since you last looked${fresh.versions > 1 ? `, across ${fresh.versions} versions` : ''}.`;
    action = '<button class="btn small primary" data-next="whatsnew">See what changed</button>';
  } else {
    // With nothing waiting, there is no next step to announce, so the space
    // goes to the page. The bar above the page says how to type and save.
    return '';
  }
  return `<div class="nextstep" role="status">
    <span class="nextstep-icon" aria-hidden="true">${icon(glyph)}</span>
    <span class="nextstep-text">${text}</span>
    <span class="nextstep-actions">${action}</span>
  </div>`;
}

// Joins names as a sentence would: Ann, Ben and Cleo.
function listWords(items) {
  const xs = [...new Set(items)].filter(Boolean);
  if (xs.length <= 1) return xs[0] || 'Someone';
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

// ---- The page ------------------------------------------------------------------
// The document itself, laid out as a page. Every ordinary paragraph can be
// edited where it stands. Word carries structure this application cannot
// safely rewrite (tracked changes, fields, drawings, tables), and those parts
// are shown in place and left to Word rather than quietly flattened.

// Page geometry comes from the document's own section properties, in Word's
// twentieths of a point, so the page is the width the author set.
function pageMetrics(page) {
  const inch = 1440;
  return {
    width: (page.width / inch).toFixed(2),
    left: (page.left / inch).toFixed(2),
    right: (page.right / inch).toFixed(2),
  };
}

function renderDocument() {
  if (state.docLoading && !state.doc) {
    return '<div class="canvas-wrap"><p class="quiet-note">Opening the document…</p></div>';
  }
  if (!state.doc) {
    return `<div class="canvas-wrap"><p class="quiet-note">This document could not be laid out here. Press Edit to work on it in ${esc(editorName())}.</p></div>`;
  }
  const { blocks, page } = state.doc;
  const m = pageMetrics(page);
  const readOnly = blocks.filter(b => !b.editable).length;
  const dirty = state.pending.size;
  const showWho = !!state.who;
  const sheet = blocks.map((b, i) => renderBlock(b, blocks[i - 1])).join('');
  return `
    <div class="canvas-bar">
      <div class="canvas-status">${canvasStatus()}</div>
      <span class="spacer"></span>
      <button class="btn small${showWho ? ' on' : ''}" id="who-toggle" aria-pressed="${showWho}" title="Show beside each paragraph who last changed it">${icon('who')}Who wrote this?</button>
      ${readOnly ? `<span class="canvas-note" title="Tables, pictures, fields, and tracked changes are shown here and changed in ${esc(editorName())}">${plural(readOnly, 'locked part')}</span>` : ''}
      <button class="btn small" id="canvas-discard" ${dirty ? '' : 'disabled'}>Undo my typing</button>
      <button class="btn small primary" id="canvas-save" ${dirty && !state.saving ? '' : 'disabled'}>${state.saving ? 'Saving…' : 'Save as a version'}</button>
    </div>
    <div class="canvas-wrap${showWho ? ' with-who' : ''}">
      <div class="page" data-style="--page-w:${m.width}in;--page-ml:${m.left}in;--page-mr:${m.right}in">
        ${sheet}
      </div>
    </div>`;
}

function canvasStatus() {
  const n = state.pending.size;
  return n
    ? `<span class="dot-live" aria-hidden="true"></span>${plural(n, 'paragraph')} changed, not saved yet`
    : '<span class="dot-rest" aria-hidden="true"></span>All saved. Click any paragraph to type.';
}

// The mark in the margin naming who last changed a paragraph. It is a button:
// pressing it opens that version in the history.
function whoMark(index) {
  const credit = state.who && state.who[index];
  if (!credit) return '';
  const name = personName(credit.author);
  const label = `${name}, ${relTime(credit.ts)}${credit.atLeast ? ' or earlier' : ''}`;
  return `<button class="whomark" data-who-commit="${esc(credit.commitId)}" aria-label="Last changed by ${esc(label)}. Show that version" title="Last changed by ${esc(label)}">${avatar(credit.author, true)}</button>`;
}

// One block on the page. Editable paragraphs carry their index so an edit
// knows which block it belongs to; parts left to Word say so in a quiet note
// on the first of a run rather than looking broken.
function renderBlock(b, prev) {
  const who = whoMark(b.index);
  if (b.kind === 'table') {
    return `<div class="blk locked" data-locked="table">${who}
      <table class="doc-table">${b.rows.map(row =>
        `<tr>${row.map(cell => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</table>
      <span class="locked-note">A table, changed in ${esc(editorName())}</span>
    </div>`;
  }
  if (!b.editable) {
    const opens = !prev || prev.editable || prev.reason !== b.reason;
    let body = b.text ? `<p class="para">${esc(b.text)}</p>` : '';
    let note = '';
    if (b.segments) {
      body = `<p class="para tracked">${b.segments.map(s => s.op === 'eq' ? esc(s.text)
        : `<${s.op === 'ins' ? 'ins' : 'del'} data-style="--lane:${authorColor(s.author)}" title="${s.op === 'ins' ? 'Added' : 'Removed'} by ${esc(personName(s.author))}">${esc(s.text)}</${s.op === 'ins' ? 'ins' : 'del'}>`).join('')}</p>`;
      if (opens) note = '<button class="locked-note linklike" data-next="settle">Waiting for a decision</button>';
    } else if (opens) {
      note = `<span class="locked-note">Holds ${esc(b.reason)}, changed in ${esc(editorName())}</span>`;
    }
    return `<div class="blk locked" data-locked="1">${who}${body}${note}</div>`;
  }
  const pending = state.pending.get(b.index);
  const text = pending !== undefined ? pending : b.text;
  const tag = b.heading ? `h${Math.min(6, b.heading + 1)}` : 'p';
  const classes = [
    'para',
    b.heading ? `h${b.heading}` : '',
    b.listed ? 'listed' : '',
    b.justify !== 'left' ? `just-${b.justify}` : '',
    pending !== undefined ? 'edited' : '',
  ].filter(Boolean).join(' ');
  // The runs carry the formatting, so a paragraph with no pending edit shows
  // its bold and italic phrases. Once edited, it shows as plain text until the
  // save comes back, since the run boundaries have moved.
  // An edited paragraph shows what changed, added words underlined and
  // removed words struck through, whenever it is not being typed in. Typing
  // happens on plain text, so the marks never get in the way of the caret.
  if (pending !== undefined && document.activeElement?.dataset?.block !== String(b.index)) {
    const marked = `<${tag} class="${classes}" data-block="${b.index}" data-marked="1" contenteditable="true"
    spellcheck="true" aria-label="${b.heading ? `Heading, level ${b.heading}` : `Paragraph ${b.index + 1}`}, changed and not saved yet">${markedEdit(b.text, pending) || '<br>'}</${tag}>`;
    return who ? `<div class="blk">${who}${marked}</div>` : marked;
  }
  const body = pending === undefined && b.runs.length
    ? b.runs.map(r => {
        const inner = esc(r.text) || '';
        const wrapped = r.bold ? `<b>${inner}</b>` : inner;
        const italicized = r.italic ? `<i>${wrapped}</i>` : wrapped;
        return r.underline ? `<u>${italicized}</u>` : italicized;
      }).join('')
    : esc(text);
  const described = b.heading ? `Heading, level ${b.heading}` : `Paragraph ${b.index + 1}`;
  const para = `<${tag} class="${classes}" data-block="${b.index}" contenteditable="true"
    spellcheck="true" aria-label="${described}">${body || '<br>'}</${tag}>`;
  return who ? `<div class="blk">${who}${para}</div>` : para;
}

// Loads the document behind the copy being read. Called when a document opens
// and after anything that changes what its working file holds.
async function loadDocument({ keepPending = false } = {}) {
  if (!state.selected || !state.detail) return;
  const forDoc = state.selected;
  state.docLoading = true;
  if (!state.doc) renderMain();
  try {
    const r = await docuherence.documentModel(forDoc, state.detail.head);
    // The person may have moved to another document while this was on its
    // way; laying that page out with this document's text would be a silent
    // mix up, so a late answer is set aside.
    if (state.selected !== forDoc) return;
    state.doc = r.model;
    state.docFingerprint = r.fingerprint || '';
    state.docHead = state.detail.branches[state.detail.head];
  } catch {
    if (state.selected !== forDoc) return;
    state.doc = null;
    state.docFingerprint = '';
  }
  state.docLoading = false;
  if (!keepPending) state.pending = new Map();
  // Who wrote what changes whenever the page does, so it is asked again
  // rather than left describing an older page.
  if (state.who) state.who = await docuherence.whoWrote(forDoc).catch(() => null);
  renderMain();
}

// Writes what is on the page into the working file without keeping a version.
// The change still counts as unsaved, so the next save in the editor keeps it
// as part of one version.
async function handOverEdits() {
  if (!state.pending.size || state.saving) return true;
  const edits = [...state.pending.entries()].map(([index, text]) => ({ index, text }));
  state.saving = true;
  try {
    const r = await docuherence.applyEdits(state.selected, edits, null, state.docFingerprint, false);
    if (r && r.stale) {
      state.saving = false;
      await loadDocument({ keepPending: true });
      toast('This document changed on disk, so the page caught up. Look your text over and press Edit again.');
      return false;
    }
    state.doc = r.model;
    state.docFingerprint = r.fingerprint || '';
    return true;
  } catch {
    toast('Your text could not be handed across. It is still on the page.');
    return false;
  } finally {
    state.saving = false;
  }
}

// Keeps every pending edit as a single version, as one save in an editor
// would, rather than one version per paragraph.
async function saveEdits() {
  if (!state.pending.size || state.saving) return;
  const edits = [...state.pending.entries()].map(([index, text]) => ({ index, text }));
  const count = edits.length;
  state.saving = true;
  renderMain();
  try {
    const r = await docuherence.applyEdits(state.selected, edits,
      `Edited ${plural(count, 'paragraph')}`, state.docFingerprint);
    if (r && r.stale) {
      // The document moved underneath the page. Edits name paragraphs by
      // position and those positions may no longer mean what they meant, so
      // they are held on the page rather than written.
      state.saving = false;
      await loadDocument({ keepPending: true });
      toast('This document changed while you were writing. Your typing is still on the page; look it over and save again.');
      return;
    }
    state.doc = r.model;
    state.docFingerprint = r.fingerprint || '';
    state.pending = new Map();
    await select(state.selected, { keepPending: true });
    toast(r.commit ? `Kept as ${prettyLabel(r.commit)}` : 'Nothing had changed, so no new version was needed');
  } catch {
    toast('That save could not be kept. Your text is still on the page.');
  } finally {
    state.saving = false;
    renderMain();
  }
}

// ---- What changed ------------------------------------------------------------------
// A comparison of two versions fills the middle of the window in place of the
// page. When the newer of the two is the version on the page, each paragraph
// that was edited or removed can be brought back on its own.

function diffRow(row, restorable, fromId = '') {
  const back = restorable && ['edited', 'deleted', 'movedFrom'].includes(row.type)
    ? `<button class="btn small quiet bring" data-bring-a="${row.a}" data-bring-b="${row.b ?? ''}" data-bring-type="${row.type}"${fromId ? ` data-bring-from="${esc(fromId)}"` : ''}>${icon('undo')}Bring this back</button>`
    : '';
  if (row.type === 'same') return `<div class="diffrow same">${esc(row.text) || '&nbsp;'}</div>`;
  if (row.type === 'commented') {
    const what = [row.added ? `${plural(row.added, 'comment')} added` : '', row.removed ? `${row.removed} removed` : '']
      .filter(Boolean).join(', ');
    const said = (row.comments || []).map(c => `<div class="saidrow">${avatar(c.author, true)}<b>${esc(personName(c.author))}</b><span>${esc(c.text)}</span></div>`).join('');
    return `<div class="diffrow commented"><span class="tag">${what}</span>${esc(row.text)}${said}</div>`;
  }
  if (row.type === 'inserted') return `<div class="diffrow inserted"><span class="tag">Added</span>${esc(row.text)}</div>`;
  if (row.type === 'deleted') return `<div class="diffrow deleted"><span class="tag">Removed</span><del>${esc(row.text)}</del>${back}</div>`;
  if (row.type === 'movedFrom') return `<div class="diffrow moved"><span class="tag">Moved from here</span>${esc(row.text)}</div>`;
  if (row.type === 'movedTo') return `<div class="diffrow moved"><span class="tag">Moved to here</span>${esc(row.text)}</div>`;
  const inner = row.segments.map(s =>
    s.op === 'eq' ? esc(s.text) : s.op === 'ins' ? `<ins>${esc(s.text)}</ins>` : `<del>${esc(s.text)}</del>`).join('');
  const moved = row.relocated ? ' and moved' : '';
  const media = row.mediaOnly ? ': a picture or embedded object changed' : '';
  return `<div class="diffrow edited"><span class="tag">Changed${moved}${media}</span>${inner}${back}</div>`;
}

function diffStats(r) {
  const s = r.stats;
  const bits = [
    s.inserted ? `<span class="stat"><span class="chip ins" aria-hidden="true"></span>${s.inserted} added</span>` : '',
    s.deleted ? `<span class="stat"><span class="chip del" aria-hidden="true"></span>${s.deleted} removed</span>` : '',
    s.edited ? `<span class="stat">${s.edited} changed</span>` : '',
    s.moved ? `<span class="stat"><span class="chip mov" aria-hidden="true"></span>${s.moved} moved</span>` : '',
    s.commented ? `<span class="stat">${s.commented} comments</span>` : '',
  ].filter(Boolean);
  return `<div class="diffstats">${bits.length ? bits.join('') : '<span class="stat">No differences in the words</span>'}</div>`;
}

const DIFF_LEGEND = '<p class="legend"><span><ins>Underlined</ins> words were added.</span>'
  + '<span><del>Struck through</del> words were removed.</span>'
  + '<span>Changes are found even when Track Changes was off.</span></p>';

function renderCompare(det) {
  const byId = Object.fromEntries(det.commits.map(c => [c.id, c]));
  const [oldId, newId] = state.compareResult.pair;
  const steps = state.compareResult.steps;
  const headId = det.branches[det.head];
  const top = (title, extra = '') => `<div class="center-head">
      <button class="btn quiet small" id="close-compare">${icon('back')}Back to the page</button>
      <h2>${title}</h2>
      <span class="spacer"></span>${extra}
    </div>`;
  if (steps) {
    // Newest first, since that is usually the one wanted. Each comparison is
    // still made against the version before it, so every change appears under
    // the name of the person who made it.
    const sections = [...steps].reverse().map(({ commit, result, from }) => {
      const changed = result.rows.some(x => x.type !== 'same');
      // Only the newest step compares against the page as it stands, so only
      // its paragraphs can be brought back from here.
      const restorable = commit.id === headId && !!from;
      return `<div class="diffstep">
        <div class="diffstep-head">${avatar(commit.author, true)}<b>${esc(personName(commit.author))}</b>
          <span class="ago">${esc(prettyLabel(commit))}, ${esc(relTime(commit.ts))}</span></div>
        ${changed ? diffStats(result) + result.rows.filter(x => x.type !== 'same').map(x => diffRow(x, restorable, from)).join('')
          : '<div class="diffrow same">Nothing changed in this version.</div>'}
      </div>`;
    }).join('');
    return top(`Everything that changed since you last looked, ${steps.length === 1 ? 'in one version' : `across ${steps.length} versions`}`)
      + `<div class="center-scroll">${sections}${DIFF_LEGEND}</div>`;
  }
  const r = state.compareResult.result;
  const restorable = newId === headId;
  const report = `<button class="btn small" id="change-report" title="A Word file with every difference marked as a tracked change, for anyone to read">${icon('import')}Save as a Word file</button>`;
  const onlyChanges = state.compareResult.onlyChanges !== false;
  const rows = onlyChanges ? r.rows.filter(x => x.type !== 'same') : r.rows;
  return top(`${esc(prettyLabel(byId[oldId]))} compared with ${esc(prettyLabel(byId[newId]))}${restorable ? ' (the version on the page)' : ''}`, report)
    + `<div class="center-scroll">
      <div class="compare-tools">${diffStats(r)}
        <button class="btn quiet small" id="toggle-same" aria-pressed="${!onlyChanges}">${onlyChanges ? 'Show the whole document' : 'Show only the changes'}</button>
      </div>
      ${restorable ? '<p class="quiet-note">Changed your mind about something? Press Bring this back beside a paragraph to put the older wording back. It is kept as a new version, so nothing is lost.</p>' : ''}
      ${rows.length ? rows.map(x => diffRow(x, restorable)).join('') : '<div class="diffrow same">These two versions read the same.</div>'}
      ${DIFF_LEGEND}
    </div>`;
}

// ---- Deciding on changes ----------------------------------------------------------
// Tracked changes, from a combine or from a colleague's work arriving, laid out
// one group at a time with both readings side by side. Choices are collected
// and kept as one version when the person is done, so picking is free to
// change until then.

function renderSettle() {
  const groups = state.changes || [];
  const decided = Object.keys(state.decisions).length;
  const top = `<div class="center-head">
      <button class="btn quiet small" id="close-settle">${icon('back')}Back to the page</button>
      <h2>${groups.length ? `${plural(groups.length, 'change')} waiting for a decision` : 'Nothing is waiting for a decision'}</h2>
      <span class="spacer"></span>
      ${groups.length ? `<button class="btn small" id="settle-all-accept">Use every change</button>
      <button class="btn small" id="settle-all-reject">Keep everything as it was</button>` : ''}
    </div>`;
  if (!groups.length) {
    return top + '<div class="center-scroll"><p class="quiet-note">Every change in this document has been decided. Back on the page, anything new from a colleague will show up here.</p></div>';
  }
  const cards = groups.map((g, n) => {
    const choice = state.decisions[g.id];
    const newer = listWords(g.proposedBy.map(personName));
    const older = g.removedBy.length && g.removedBy.join() !== g.proposedBy.join()
      ? listWords(g.removedBy.map(personName)) : '';
    if (!g.settleable) {
      return `<article class="settle-card word-only">
        <h3>Change ${n + 1} of ${groups.length}</h3>
        <p class="quiet-note">This change moves text or changes its formatting, which only ${esc(editorName())} can decide safely. Open the document with Edit and use Accept or Reject there.</p>
      </article>`;
    }
    const reading = (lines) => lines.length
      ? lines.map(l => `<p>${esc(l) || '<span class="quiet-note">An empty line</span>'}</p>`).join('')
      : '<p class="quiet-note">Nothing: these words are removed</p>';
    return `<article class="settle-card${choice ? ' decided' : ''}" data-group="${esc(g.id)}">
      <h3>Change ${n + 1} of ${groups.length}</h3>
      <div class="readings">
        <div class="reading${choice === 'reject' ? ' chosen' : ''}">
          <div class="reading-head">As it was${older ? `, from ${esc(older)}` : ''}</div>
          ${reading(g.rejected)}
          <button class="btn small${choice === 'reject' ? ' primary' : ''}" data-decide="reject" data-group="${esc(g.id)}" aria-pressed="${choice === 'reject'}">${choice === 'reject' ? icon('check') : ''}Keep this</button>
        </div>
        <div class="reading${choice === 'accept' ? ' chosen' : ''}">
          <div class="reading-head">With the change${newer ? `, from ${esc(newer)}` : ''}</div>
          ${reading(g.accepted)}
          <button class="btn small${choice === 'accept' ? ' primary' : ''}" data-decide="accept" data-group="${esc(g.id)}" aria-pressed="${choice === 'accept'}">${choice === 'accept' ? icon('check') : ''}Use this</button>
        </div>
      </div>
    </article>`;
  }).join('');
  return top + `<div class="center-scroll">
    <p class="quiet-note">Choose one reading for each change. Nothing is written until you press Save my decisions, and the result is kept as a new version, so every earlier version stays as it was.</p>
    ${cards}
    <div class="settle-foot">
      <span>${decided} of ${groups.filter(g => g.settleable).length} decided</span>
      <span class="spacer"></span>
      <button class="btn primary" id="settle-save" ${decided ? '' : 'disabled'}>${icon('check')}Save my decisions</button>
    </div>
  </div>`;
}

// ---- The panel beside the page -------------------------------------------------

function renderPanel(det) {
  if (state.panel === 'comments') return renderComments(det);
  if (state.panel === 'people') return renderPeople(det);
  return renderHistory(det);
}

// The history: every version of every copy in one feed, newest first under
// day headers, each with its author's mark and its copy's color. A list in
// time order reads at once for people who have never used version control,
// where a graph reads as foreign (Kery, Horvath, and Myers, 2017), so the
// list comes first and the map of copies is one toggle away.
function renderHistory(det) {
  const view = state.compareMode ? 'list' : (state.settings.historyView || 'list');
  const toolbar = `<div class="panel-tools">
    <button class="btn small${state.compareMode ? ' primary' : ''}" id="a-compare" aria-pressed="${state.compareMode}">${icon('compare')}${state.compareMode ? 'Cancel' : 'Compare two'}</button>
    <span class="spacer"></span>
    ${state.compareMode ? '' : `<div class="viewtoggle" role="group" aria-label="How to show the history">
      <button class="vt${view === 'list' ? ' on' : ''}" data-tv="list" aria-pressed="${view === 'list'}">List</button>
      <button class="vt${view === 'map' ? ' on' : ''}" data-tv="map" aria-pressed="${view === 'map'}">Map</button>
    </div>`}
  </div>`;
  let html = toolbar;
  if (state.compareMode) {
    const n = state.compareSel.length;
    html += `<div class="compare-hint">${n === 0 ? 'Choose the two versions to compare.' : n === 1 ? 'Now choose the second one.' : 'Ready.'}
      ${n === 2 ? '<button class="btn small primary" id="run-compare">Compare these two</button>' : ''}</div>`;
  }
  if (view === 'map') return html + renderMap(det);
  const shown = [...det.commits].sort((x, y) => y.ts - x.ts);
  let lastDay = null;
  html += '<div class="strata" role="list">';
  for (const c of shown) {
    const day = dayLabel(c.ts);
    if (day !== lastDay) { html += `<div class="dayhead" role="presentation">${esc(day)}</div>`; lastDay = day; }
    html += versionCard(c, det, {
      expanded: state.expandedId === c.id && !state.compareMode,
      selecting: state.compareMode,
      chosen: state.compareSel.includes(c.id),
    });
  }
  return html + '</div>';
}

// Versions numbered alike on two copies, such as your Version 2 and a
// colleague's, are told apart by where each came from: anything not on the
// line of saves leading to the version on the page came in from another copy.
const mainLines = new WeakMap();
function offLine(c, det) {
  let line = mainLines.get(det);
  if (!line) {
    line = new Set();
    const byId = new Map((det.commits || []).map(x => [x.id, x]));
    let id = det.branches[det.head];
    while (id && byId.has(id) && !line.has(id)) { line.add(id); id = (byId.get(id).parents || [])[0]; }
    mainLines.set(det, line);
  }
  if (line.has(c.id)) return '';
  const mine = !c.author || c.author === state.settings.author;
  return mine ? 'From another copy' : `From ${c.author}’s copy`;
}

// One version as a card. The list is made of these, and the map shows one
// beneath itself for whichever dot is chosen, so both views speak alike.
function versionCard(c, det, { expanded = false, selecting = false, chosen = false } = {}) {
  const headId = det.branches[det.head];
  const branch = c.branch || det.head;
  const lane = laneFor(branch, det.branches);
  const foreign = branch !== det.head;
  const classes = ['layer', c.published ? 'published' : '', foreign ? 'foreign' : '',
    expanded ? 'expanded' : '', selecting ? 'selectable' : '', chosen ? 'selected' : ''].filter(Boolean).join(' ');
  return `<div class="${classes}" role="listitem">
    <button class="layer-head" data-commit="${esc(c.id)}" aria-expanded="${expanded}"${selecting ? ` aria-pressed="${chosen}"` : ''}>
      <span class="thread" data-style="--lane:${lane}" aria-hidden="true"><span class="rail-line"></span><span class="knot"></span></span>
      ${avatar(c.author)}
      <span class="layer-text">
        <span class="layer-title"><span class="vlabel">${esc(prettyLabel(c))}</span>${c.name ? `<span class="vname">${esc(c.name)}</span>` : ''}${c.id === headId ? '<span class="badge">On the page</span>' : ''}${(c.parents || []).length > 1 ? '<span class="badge">Combined</span>' : ''}${offLine(c, det) ? `<span class="badge quiet">${esc(offLine(c, det))}</span>` : ''}</span>
        <span class="layer-meta">${esc(personName(c.author))}, <span title="${esc(stamp(c.ts))}">${esc(relTime(c.ts))}</span>${foreign ? ` <span class="copychip"><span class="lane" data-style="background:${lane}"></span>${esc(displayBranch(branch, state.settings.author))}</span>` : ''}</span>
        ${c.message ? `<span class="msg">${esc(c.message)}</span>` : ''}
      </span>
    </button>
    ${expanded ? layerActions(c, det, foreign) : ''}
  </div>`;
}

// What can be done with one version, revealed by pressing it. The version on
// the page can take a note, a name, or become a milestone; a version in
// another copy can be looked at or combined in; and any version can be
// compared, saved as a Word file, or brought back.
function layerActions(c, det, foreign) {
  const headId = det.branches[det.head];
  const acts = [];
  const parent = (c.parents || [])[0];
  if (parent) acts.push(`<button class="btn small" data-act="compare-prev" data-commit="${esc(c.id)}">${icon('compare')}What changed here</button>`);
  if (c.id !== headId) acts.push(`<button class="btn small" data-act="compare-now" data-commit="${esc(c.id)}">Compare with the page</button>`);
  if (c.id === headId) {
    acts.push(`<button class="btn small" data-act="note" data-commit="${esc(c.id)}">Add a note</button>`);
    acts.push(`<button class="btn small" data-act="publish" data-commit="${esc(c.id)}">Mark as a milestone</button>`);
  }
  acts.push(`<button class="btn small" data-act="name" data-commit="${esc(c.id)}">Give it a name</button>`);
  acts.push(`<button class="btn small" data-act="copy" data-commit="${esc(c.id)}" data-label="${esc(prettyLabel(c))}">Save as a Word file</button>`);
  if (!foreign) {
    if (c.id !== headId) {
      const headTs = det.commits.find(x => x.id === headId)?.ts || 0;
      const forward = (c.ts || 0) > headTs;
      acts.push(`<button class="btn small" data-act="revert" data-commit="${esc(c.id)}">${icon('undo')}${forward ? 'Use this version' : 'Go back to this version'}</button>`);
    }
    acts.push(`<button class="btn small" data-act="returned" data-commit="${esc(c.id)}" title="Bring in a copy of this version that came back from someone outside Docuherence">Add a returned copy</button>`);
  } else {
    acts.push(`<button class="btn small" data-act="view-copy" data-branch="${esc(c.branch)}">Open this copy</button>`);
    // Combining is offered only while that copy holds work this one lacks.
    if (waitingCopies(det).some(w => w.name === c.branch)) {
      acts.push(`<button class="btn small primary" data-act="combine-copy" data-branch="${esc(c.branch)}">${icon('merge')}Combine into ${esc(displayBranch(det.head, state.settings.author))}</button>`);
    }
  }
  return `<div class="layer-actions">${acts.join('')}</div>`;
}

// The map: the document's whole life as streams. Time runs left to right;
// each copy is a colored stream with its owner's name; versions are dots; a
// combine is two streams meeting; milestones are diamonds. Storyline layouts
// of this kind are what narrative visualization reaches for when people must
// read parallel activity at a glance (Tanahashi and Ma, 2012), and every dot
// is a button that opens its version beneath the map.
function renderMap(det) {
  const author = state.settings.author;
  const commits = [...det.commits].sort((x, y) => x.ts - y.ts);
  const inUse = new Set(commits.map(c => c.branch || det.head));
  const lanes = [det.head, ...Object.keys(det.branches)
    .filter(b => b !== det.head && inUse.has(b)).sort()];
  const laneY = (b) => 40 + Math.max(0, lanes.indexOf(b)) * 56;
  const X0 = 24;
  const step = 44;
  const width = X0 + Math.max(1, commits.length - 1) * step + 40;
  const height = 40 + lanes.length * 56;
  const xOf = new Map(commits.map((c, i) => [c.id, X0 + i * step]));
  const byId = Object.fromEntries(commits.map(c => [c.id, c]));
  const headId = det.branches[det.head];
  let edges = '';
  let nodes = '';
  for (const c of commits) {
    const cx = xOf.get(c.id);
    const cy = laneY(c.branch || det.head);
    for (const pid of (c.parents || [])) {
      const p = byId[pid];
      if (!p) continue;
      const px = xOf.get(pid);
      const py = laneY(p.branch || det.head);
      const mx = (px + cx) / 2;
      edges += `<path d="M ${px} ${py} C ${mx} ${py}, ${mx} ${cy}, ${cx} ${cy}" stroke="${laneFor(p.branch || det.head, det.branches)}" stroke-width="3" fill="none" opacity="0.55"/>`;
    }
    const on = state.expandedId === c.id;
    const combinedFrom = (c.parents || []).length > 1
      ? [...new Set((c.parents || []).map(pid => byId[pid]).filter(Boolean).map(p => p.author).filter(x => x !== c.author))]
      : [];
    const label = `${prettyLabel(c)}${c.name ? ', ' + c.name : ''}, saved by ${personName(c.author)}`
      + (combinedFrom.length ? `, combining work from ${combinedFrom.join(', ')}` : '')
      + `. ${stamp(c.ts)}`;
    const d = 9;
    const shape = c.published
      ? `<polygon points="${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}" fill="var(--gold)" stroke="var(--surface)" stroke-width="2.5"/>`
      : `<circle cx="${cx}" cy="${cy}" r="8" fill="${authorColor(c.author)}" stroke="var(--surface)" stroke-width="2.5"/>`;
    nodes += `<g class="mapnode${on ? ' on' : ''}" data-commit="${esc(c.id)}" tabindex="0" role="button" aria-label="${esc(label)}">
      ${c.id === headId ? `<circle cx="${cx}" cy="${cy}" r="13" fill="none" stroke="${laneFor(c.branch || det.head, det.branches)}" stroke-width="1.5" opacity="0.7"/>` : ''}
      ${shape}</g>`;
  }
  const laneLabels = lanes.map(b => `
    <text x="${X0 - 8}" y="${laneY(b) - 16}" font-size="11" font-weight="600" fill="${laneFor(b, det.branches)}">${esc(fitLabel(displayBranch(b, author), 28))}</text>
    <line x1="${X0 - 8}" y1="${laneY(b)}" x2="${width - 16}" y2="${laneY(b)}" stroke="${laneFor(b, det.branches)}" stroke-width="1" opacity="0.18"/>`).join('');
  const chosen = state.expandedId && byId[state.expandedId]
    ? `<div class="map-detail">${versionCard(byId[state.expandedId], det, { expanded: true })}</div>`
    : '<p class="quiet-note">Each dot is one saved version, colored by who saved it. Each row is a separate copy. Where two rows join, work was combined. Press a dot to see that version.</p>';
  return `<div class="mapwrap"><svg class="braid" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="The copies of this document over time">
    ${laneLabels}${edges}${nodes}</svg></div>${chosen}`;
}

// Comments for everyone who works on the document, and a short list of
// things still to do. Both travel with the document when it is sent.
function renderComments(det) {
  const extras = det.extras || { tasks: [], discussions: [] };
  const byId = Object.fromEntries(det.commits.map(c => [c.id, c]));
  const notes = [...extras.discussions].sort((a, b) => b.ts - a.ts).map(c => `
    <div class="comment">
      <div class="comment-head">${avatar(c.author, true)}<b>${esc(personName(c.author))}</b><span class="ago">${esc(relTime(c.ts))}</span>
        ${c.versionId && byId[c.versionId] ? `<span class="on">on ${esc(prettyLabel(byId[c.versionId]))}</span>` : ''}</div>
      <p>${esc(c.text)}</p>
    </div>`).join('') || '<p class="quiet-note">No comments yet. Comments stay with the document and travel with it when you send it.</p>';
  const tasks = [...extras.tasks].sort((a, b) => a.done - b.done || b.ts - a.ts).map(t => `
    <label class="task${t.done ? ' done' : ''}">
      <input type="checkbox" ${t.done ? 'checked' : ''} data-task="${esc(t.id)}" />
      <span class="txt">${esc(t.text)}</span>
      ${t.assignee ? `<span class="meta">${esc(t.assignee)}</span>` : ''}
    </label>`).join('') || '<p class="quiet-note">Nothing on the to do list.</p>';
  return `<h2 class="panel-title">Comments</h2>
    <div class="composer">
      <textarea id="comment-text" rows="2" placeholder="Write a comment for everyone on this document" aria-label="New comment"></textarea>
      <button class="btn primary small" id="comment-add">Post</button>
    </div>
    <div class="comments">${notes}</div>
    <h2 class="panel-title">To do</h2>
    <div class="composer row">
      <input id="task-text" type="text" placeholder="Something that needs doing" aria-label="New task" />
      <input id="task-who" type="text" placeholder="Who" aria-label="Who will do it" />
      <button class="btn small" id="task-add">Add</button>
    </div>
    <div class="tasks">${tasks}</div>`;
}

// From each person: who has worked on this document, how much, and when, and
// for each other copy, whether it holds work this one does not have yet. This
// is the place to look before sending, so nothing anyone wrote is left behind.
function renderPeople(det) {
  const people = new Map();
  for (const c of det.commits) {
    const name = c.author || 'Someone';
    const p = people.get(name) || { name, versions: 0, last: 0 };
    p.versions++;
    p.last = Math.max(p.last, c.ts || 0);
    people.set(name, p);
  }
  const busy = new Set((state.activity || []).filter(p => p.docId === state.selected).map(p => p.author));
  const rows = [...people.values()].sort((a, b) => b.last - a.last).map(p => `
    <div class="person">${avatar(p.name)}
      <div><b>${esc(personName(p.name))}</b>
        <span class="meta">${plural(p.versions, 'version')}, the latest ${esc(relTime(p.last))}${busy.has(p.name) ? ', editing now' : ''}</span></div>
    </div>`).join('');
  const waiting = waitingCopies(det);
  const copies = waiting.map(w => `
    <div class="waiting">
      <div><span class="lane" data-style="background:${laneFor(w.name, det.branches)}" aria-hidden="true"></span><b>${esc(displayBranch(w.name, state.settings.author))}</b>
        <span class="meta">${plural(w.count, 'version')} not in the copy on the page, from ${esc(listWords(w.authors.map(personName)))}</span></div>
      <div class="waiting-actions">
        <button class="btn small" data-next="look" data-branch="${esc(w.name)}">Look first</button>
        <button class="btn small primary" data-next="combine" data-branch="${esc(w.name)}">${icon('merge')}Combine</button>
      </div>
    </div>`).join('');
  return `<h2 class="panel-title">Who has worked on this</h2>
    <div class="people">${rows || '<p class="quiet-note">No one yet.</p>'}</div>
    <h2 class="panel-title">Work waiting to be combined</h2>
    ${copies || `<p class="quiet-note">${Object.keys(det.branches).length > 1
      ? 'Every other copy’s work is already in the copy on the page. Nothing is waiting.'
      : 'There is only one copy of this document, so nothing is waiting.'}</p>`}`;
}

// ---- Dialogs ---------------------------------------------------------------------
// One container serves every dialog. Focus moves to the first control on open,
// Tab stays inside, and Escape or a press outside closes it.

let modalOnClose = null;
let modalReturn = null;

function openModal(html, onClose = null, { wide = false } = {}) {
  // Another window takes over from Show me, so its circle does not linger
  // over a window it has nothing to say about.
  if (walk && !walkBusy) stopWalk();
  if (!$('#scrim').classList.contains('open')) modalReturn = document.activeElement;
  $('#modal').innerHTML = html;
  $('#modal').classList.toggle('wide', wide);
  $('#scrim').classList.add('open');
  modalOnClose = onClose;
  const heading = $('#modal').querySelector('h1, h2');
  $('#modal').setAttribute('aria-label', heading ? heading.textContent : 'Dialog');
  const first = $('#modal').querySelector('input, select, textarea, button:not([data-close])') || $('#modal').querySelector('button');
  if (first) first.focus();
}

function closeModal() {
  $('#scrim').classList.remove('open');
  $('#modal').classList.remove('wide');
  if (modalOnClose) { const fn = modalOnClose; modalOnClose = null; fn(); }
  if (modalReturn && document.contains(modalReturn)) modalReturn.focus();
  modalReturn = null;
}

// Keeps Tab inside an open dialog or walk card, so a keyboard user cannot
// wander behind it into controls that are covered.
function trapTab(container, e) {
  if (e.key !== 'Tab') return;
  const items = [...container.querySelectorAll('button, input, select, textarea, [tabindex="0"]')]
    .filter(el => !el.disabled && el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

// A title, one sentence of consequence, one text box, and OK. Enter submits.
function promptModal(title, lead, placeholder, onOk, value = '', okLabel = 'OK') {
  openModal(`
    <h2>${esc(title)}</h2>
    <p class="lead">${esc(lead)}</p>
    <input type="text" id="m-input" placeholder="${esc(placeholder)}" value="${esc(value)}" aria-label="${esc(placeholder)}" />
    <div class="row">
      <button class="btn" data-close>Cancel</button>
      <button class="btn primary" id="m-ok">${esc(okLabel)}</button>
    </div>`);
  $('#m-ok').addEventListener('click', () => {
    const v = $('#m-input').value.trim();
    if (v) { closeModal(); onOk(v); }
  });
  $('#m-input').addEventListener('keydown', e => { if (e.key === 'Enter') $('#m-ok').click(); });
}

// A question with two answers, the safe one first and focused.
function confirmModal(title, lead, okLabel, onOk, { danger = false } = {}) {
  openModal(`
    <h2>${esc(title)}</h2>
    <p class="lead">${esc(lead)}</p>
    <div class="row">
      <button class="btn" data-close>Cancel</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" id="m-ok">${esc(okLabel)}</button>
    </div>`);
  $('#m-ok').addEventListener('click', () => { closeModal(); onOk(); });
}

function nameModal(after = null) {
  promptModal('Your name', 'It goes on every version you save and every comment you write, so everyone can tell whose work is whose. Use the same name on every computer you work on.',
    'For example, Ada Lovelace', async v => {
      state.settings = await docuherence.setSettings({ ...state.settings, author: v });
      await refresh();
      toast(`Thanks, ${v.split(/\s+/)[0]}. Your versions will carry your name.`);
      if (after) after();
    }, state.settings.author || '', 'Save my name');
}

// ---- Combining ---------------------------------------------------------------------

async function combine(branch) {
  const det = state.detail;
  if (!det) return;
  const docId = state.selected;
  const r = await docuherence.merge(docId, branch, det.head);
  await select(docId);
  if (r.conflicts) {
    toast(`Combined. ${plural(r.conflicts, 'place')} where you both changed the same words ${r.conflicts === 1 ? 'is' : 'are'} waiting for you to decide.`,
      { label: 'Decide now', run: () => openSettle() });
  } else {
    toast('Combined. All of their work is now in this copy.');
  }
}

async function openSettle() {
  await loadChanges();
  state.center = 'settle';
  state.decisions = {};
  renderMain();
  $('.center')?.focus?.();
}

function branchSwitchModal(det) {
  openModal(`
    <h2>Copies of this document</h2>
    <p class="lead">Each copy is its own line of versions of the same document, usually one per person. Open one to read or work in it. Combine brings one copy's work into another.</p>
    <div class="choice column">
      ${Object.keys(det.branches).map(b => `
        <button class="btn" data-switch="${esc(b)}" aria-pressed="${b === det.head}">
          <span class="lane" data-style="background:${laneFor(b, det.branches)}" aria-hidden="true"></span>${esc(displayBranch(b, state.settings.author))}${b === det.head ? ' (on the page)' : ''}
        </button>`).join('')}
    </div>
    <div class="row"><button class="btn" data-close>Close</button></div>`);
  $('#modal').querySelectorAll('[data-switch]').forEach(btn =>
    btn.addEventListener('click', async () => {
      closeModal();
      await docuherence.checkout(state.selected, btn.dataset.switch);
      await select(state.selected);
    }));
}

// Less frequent actions, kept behind one button so the row of actions stays
// short. They are grouped by purpose, and the one that puts the document away
// sits last, apart from the rest.
function moreModal(det) {
  const others = Object.keys(det.branches).filter(b => b !== det.head && !b.includes('@'));
  openModal(`
    <h2>${esc(det.meta.title)}</h2>
    <div class="group">
      <h3>This document</h3>
      <div class="choice">
        <button class="btn" id="mm-rename">Rename</button>
        <button class="btn" id="mm-collection">Put in a group</button>
        <button class="btn" id="mm-publish">Mark a milestone</button>
      </div>
      <p class="hint">A milestone is a version worth finding again later, such as the one you sent out.</p>
    </div>
    <div class="group">
      <h3>Copies and versions</h3>
      <div class="choice">
        <button class="btn" id="mm-copy">Start a separate copy</button>
        ${others.length ? '<button class="btn" id="mm-switch">Open another copy</button>' : ''}
        ${others.length ? '<button class="btn" id="mm-combine">Combine a copy in</button>' : ''}
        <button class="btn" id="mm-import">Add a Word file as the next version</button>
        <button class="btn" id="mm-settle">Decide on tracked changes</button>
      </div>
      <p class="hint">A separate copy lets a line of work go its own way without touching this one.</p>
    </div>
    <div class="group last">
      <h3>Putting it away</h3>
      <div class="choice">
        <button class="btn" id="mm-archive">${det.meta.archived ? 'Take out of the archive' : 'Archive'}</button>
        <button class="btn danger" id="mm-delete">${icon('trash')}Remove this document</button>
      </div>
      <p class="hint">Archiving hides the document and keeps everything. Removing moves it to Recently removed, where it stays for 30 days.</p>
    </div>
    <div class="row"><button class="btn" data-close>Close</button></div>`);
  const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
  on('#mm-publish', async () => {
    closeModal();
    const c = await docuherence.publish(state.selected);
    toast(`Marked as ${prettyLabel(c)}. It carries a gold diamond in the history.`);
    await select(state.selected);
  });
  on('#mm-copy', () => promptModal('Start a separate copy', 'A separate copy is its own line of versions of this same document. Give it a short name, such as Board review.', 'Name of the copy', async v => {
    await docuherence.branch(state.selected, v.replace(/\s+/g, '-').toLowerCase());
    await select(state.selected);
    toast('Started. You are now working in the new copy.');
  }));
  on('#mm-switch', () => branchSwitchModal(det));
  on('#mm-combine', () => combineModal(det));
  on('#mm-settle', () => { closeModal(); openSettle(); });
  on('#mm-import', async () => {
    closeModal();
    const c = await docuherence.importVersion(state.selected);
    if (c) { toast(`Added as ${prettyLabel(c)}`); await select(state.selected); }
  });
  on('#mm-rename', () => promptModal('Rename this document', 'Only the name shown in Docuherence changes. Every version stays as it is.', 'New name',
    async v => { await docuherence.renameDocument(state.selected, v); await select(state.selected); await refresh(); }, det.meta.title));
  on('#mm-collection', () => promptModal('Put in a group', 'Groups gather related documents on Home. Type an existing group or a new one.', 'Group name',
    async v => { await docuherence.setCollection(state.selected, v); await refresh(); }, det.meta.collection || ''));
  on('#mm-archive', async () => {
    closeModal();
    await docuherence.archiveDocument(state.selected, !det.meta.archived);
    await refresh();
  });
  on('#mm-delete', () => {
    const docId = state.selected;
    const title = det.meta.title;
    confirmModal(`Remove “${title}”?`,
      'It moves to Recently removed, on Home, with every version. You can bring it back for 30 days. Any Word file you added it from stays where it is.',
      'Remove', async () => {
        await docuherence.deleteDocument(docId);
        state.selected = null;
        state.detail = null;
        await refresh();
        toast(`“${title}” was moved to Recently removed.`, {
          label: 'Undo',
          run: async () => { await docuherence.restoreRemoved(docId); await refresh(); await select(docId); },
        });
      }, { danger: true });
  });
}

function combineModal(det) {
  const others = Object.keys(det.branches).filter(b => b !== det.head && !b.includes('@'));
  openModal(`
    <h2>Combine into ${esc(displayBranch(det.head, state.settings.author))}</h2>
    <p class="lead">Changes to different paragraphs come in by themselves. Where you both changed the same words, both readings are kept and you choose between them afterward, here or in ${esc(editorName())}. Nothing is lost either way.</p>
    <label for="m-source">Bring in the work from</label>
    <select id="m-source">${others.map(b => `<option value="${esc(b)}">${esc(displayBranch(b, state.settings.author))}</option>`).join('')}</select>
    <div class="row">
      <button class="btn" data-close>Cancel</button>
      <button class="btn primary" id="m-merge">${icon('merge')}Combine</button>
    </div>`);
  $('#m-merge').addEventListener('click', async () => {
    const source = $('#m-source').value;
    closeModal();
    await combine(source);
  });
}

// Which installed editor opens documents. The choice is kept, and the main
// button's own label follows it.
function editorChooserModal() {
  const s = state.settings;
  openModal(`
    <h2>Open documents with</h2>
    <p class="lead">Each of these saves .docx files in place, which is what lets every save be kept. Pages is not offered because it turns documents into its own kind of file instead of saving them back.</p>
    <div class="choice column" id="ec-list">
      <button class="btn" data-v="" aria-pressed="${!s.editor}">Whatever opens .docx files on this computer</button>
      ${(state.editors || []).map(e => `<button class="btn" data-v="${esc(e.id)}" aria-pressed="${s.editor === e.id}">${esc(e.name)}</button>`).join('')}
    </div>
    <div class="row"><button class="btn" data-close>Close</button></div>`);
  $('#ec-list').addEventListener('click', async e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    state.settings = await docuherence.setSettings({ ...state.settings, editor: b.dataset.v });
    closeModal();
    render();
    toast(b.dataset.v ? `Documents will open in ${editorName()}` : 'Documents will open in whatever app this computer uses for .docx files');
  });
}

// What a shared folder is, what it costs (nothing), and the one choice that
// turns it on.
function syncModal() {
  const on = !!state.config.syncFolder;
  openModal(`
    <h2>Working with other people</h2>
    <div class="ways">
      <div class="way">
        <span class="way-icon" aria-hidden="true">${icon('send')}</span>
        <h3>Send a file</h3>
        <p>${forThisMachine('Press Send to someone on any document. You get one file holding the document and every version. Send it by AirDrop, email, or a USB stick. They open it with Open a file someone sent, work, and send it back the same way.')}</p>
      </div>
      <div class="way${on ? ' on' : ''}">
        <span class="way-icon" aria-hidden="true">${icon('folder')}</span>
        <h3>Share a folder</h3>
        <p>Everyone chooses the same folder, such as a network drive or a folder iCloud Drive, Dropbox, or OneDrive already keeps in step. About twice a minute, each person's latest work goes into it and everyone else's comes out. You also see when someone is editing.</p>
        ${on ? `<p class="where">${icon('check')}On, using ${esc(state.config.syncFolder)}</p>` : ''}
      </div>
    </div>
    ${state.settings.author ? '' : '<p class="notice">Add your name first. In a shared folder, names are how each person’s work is told apart.</p>'}
    <div class="row">
      <button class="btn" data-close>Close</button>
      ${on ? '<button class="btn" id="sm-now">Check the folder now</button>' : ''}
      ${on ? '<button class="btn" id="sm-off">Stop sharing the folder</button>' : ''}
      ${state.settings.author ? `<button class="btn primary" id="sm-choose">${on ? 'Choose a different folder' : 'Choose a shared folder'}</button>`
        : '<button class="btn primary" id="sm-name">Add my name</button>'}
    </div>`, null, { wide: true });
  const on_ = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
  on_('#sm-name', () => nameModal(syncModal));
  on_('#sm-choose', async () => { closeModal(); await docuherence.setSyncFolder(); await refresh(); });
  on_('#sm-now', async () => {
    closeModal();
    const r = await docuherence.syncNow();
    await refresh();
    const count = Array.isArray(r) ? r.length : 0;
    toast(count ? `Picked up ${plural(count, 'update')} from the shared folder` : 'Checked the shared folder. Nothing new yet.');
  });
  on_('#sm-off', async () => { closeModal(); await docuherence.clearSyncFolder(); await refresh(); });
}

// Recently removed: every document removed in the last thirty days, each one
// press from coming back.
async function removedModal() {
  const items = await docuherence.listRemoved();
  const left = (ts) => Math.max(1, 30 - Math.floor((Date.now() - ts) / 86400000));
  openModal(`
    <h2>Recently removed</h2>
    <p class="lead">Removed documents wait here with every version for 30 days, then they are cleared away.</p>
    <div class="removed-list">
      ${items.length ? items.map(r => `<div class="removed-item">
        <div><b>${esc(r.title)}</b><span class="meta">${plural(r.versions, 'version')}, removed ${esc(relTime(r.removed))}, ${plural(left(r.removed), 'day')} left</span></div>
        <button class="btn small primary" data-restore="${esc(r.id)}">${icon('undo')}Bring back</button>
        <button class="btn small quiet" data-purge="${esc(r.id)}">Clear for good</button>
      </div>`).join('') : '<p class="quiet-note">Nothing has been removed.</p>'}
    </div>
    <div class="row"><button class="btn" data-close>Close</button></div>`);
  $('#modal').querySelectorAll('[data-restore]').forEach(b => b.addEventListener('click', async () => {
    const id = await docuherence.restoreRemoved(b.dataset.restore);
    closeModal();
    await refresh();
    await select(id);
    toast('It is back, with every version.');
  }));
  $('#modal').querySelectorAll('[data-purge]').forEach(b => b.addEventListener('click', async () => {
    if (await docuherence.purgeRemoved(b.dataset.purge)) removedModal();
  }));
}

// Settings: name, how things look, how documents open, and keeping everything
// safe. Appearance choices preview the moment they are pressed and apply on
// Save, so Cancel truly cancels.
function settingsModal() {
  const s = state.settings;
  const pick = (id, options, current) => `<div class="choice" id="${id}">${options.map(([v, t]) =>
    `<button class="btn" data-v="${v}" aria-pressed="${current === v}">${t}</button>`).join('')}</div>`;
  openModal(`
    <h2>Settings</h2>
    <p class="lead">${forThisMachine('Everything here stays on this Mac.')}</p>
    <section class="settings-group">
      <h3>You</h3>
      <label for="s-name">Your name on versions and comments</label>
      <input type="text" id="s-name" value="${esc(s.author)}" placeholder="For example, Ada Lovelace" />
    </section>
    <section class="settings-group">
      <h3>How it looks</h3>
      <label>Appearance</label>
      ${pick('s-theme', [['system', 'Match this computer'], ['light', 'Light'], ['dark', 'Dark']], s.theme)}
      <label>Text size</label>
      ${pick('s-size', [['standard', 'Standard'], ['larger', 'Larger'], ['largest', 'Largest']], s.textSize || 'standard')}
      <label>Color vision</label>
      ${pick('s-cv', [['default', 'Standard'], ['deuteranopia', 'Deuteranopia'], ['protanopia', 'Protanopia'], ['tritanopia', 'Tritanopia'], ['monochromacy', 'Monochromacy']], s.colorVision || 'default')}
      <div class="sample" aria-hidden="true">
        <span>Text that was <ins>added</ins> and <del>removed</del>.</span>
        <span class="sample-lanes">People: <i class="dot-a"></i><i class="dot-b"></i><i class="dot-c"></i></span>
      </div>
      <p class="hint">Choices show at once as a preview. Added and removed words are always underlined and struck through as well, so meaning never rests on color alone.</p>
      <label>History opens as</label>
      ${pick('s-history', [['list', 'A list'], ['map', 'A map of copies']], s.historyView || 'list')}
    </section>
    <section class="settings-group">
      <h3>Documents</h3>
      <label>Open documents with</label>
      ${pick('s-editor', [['', 'This computer’s usual app'], ...(state.editors || []).map(e => [esc(e.id), esc(e.name)])], s.editor || '')}
      <label>When a colleague’s work arrives</label>
      ${pick('s-marks', [['on', 'Show their changes for me to decide'], ['off', 'Take their changes as they are']], s.markArrivals === false ? 'off' : 'on')}
      <p class="hint">Shown, their changes arrive underlined and struck through under their name, and you choose what stays. Taken as they are, the document reads as they left it. Either way every version is kept.</p>
    </section>
    <section class="settings-group">
      <h3>Keeping everything safe</h3>
      <div class="choice">
        <button class="btn" id="s-backup">${icon('shield')}Back up everything</button>
        <button class="btn" id="s-restore">Restore from a backup</button>
        <button class="btn" id="s-verify">${icon('check')}Check my history</button>
        <button class="btn" id="s-removed">${icon('trash')}Recently removed</button>
      </div>
      <p class="hint">A backup is one file holding every document and every version. Keep it somewhere other than this computer. Restoring only adds what is missing, so it never overwrites your work.</p>
    </section>
    <section class="settings-group">
      <h3>Shared folder</h3>
      <div class="choice">
        <button class="btn" id="s-sync">${state.config.syncFolder ? 'Change the shared folder' : 'Choose a shared folder'}</button>
        ${state.config.syncFolder ? '<button class="btn" id="s-sync-off">Stop sharing the folder</button>' : ''}
      </div>
      <p class="hint">${state.config.syncFolder ? esc(state.config.syncFolder) : 'Point everyone at one folder and work travels by itself. No server, no account.'}</p>
    </section>
    <section class="settings-group">
      <h3>Learning</h3>
      <div class="choice"><button class="btn" id="s-tour">Show the welcome again</button><button class="btn" id="s-walk">Show me around</button><button class="btn" id="s-check">${icon('shield')}Check that Docuherence works</button></div>
    </section>
    <div class="row sticky">
      <button class="btn" data-close>Cancel</button>
      <button class="btn primary" id="s-save">Save settings</button>
    </div>`,
    () => { applyTheme(); render(); }, { wide: true });
  const chosen = {
    theme: s.theme, cv: s.colorVision || 'default', size: s.textSize || 'standard',
    editor: s.editor || '', marks: s.markArrivals === false ? 'off' : 'on', history: s.historyView || 'list',
  };
  const preview = () => {
    const mode = chosen.theme === 'system' ? (darkQuery.matches ? 'dark' : 'light') : chosen.theme;
    document.documentElement.dataset.theme = mode;
    document.documentElement.dataset.cv = chosen.cv;
    document.documentElement.dataset.textSize = chosen.size;
  };
  const group = (id, key, live) => $(id).addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    chosen[key] = b.dataset.v;
    $(id).querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    if (live) preview();
  });
  group('#s-theme', 'theme', true);
  group('#s-cv', 'cv', true);
  group('#s-size', 'size', true);
  group('#s-editor', 'editor', false);
  group('#s-marks', 'marks', false);
  group('#s-history', 'history', false);
  const leave = (fn) => () => { modalOnClose = null; applyTheme(); closeModal(); fn(); };
  $('#s-tour').addEventListener('click', leave(openTour));
  $('#s-walk').addEventListener('click', leave(() => showMe(['startCards', 'docGrid', 'name', 'sync', 'help', 'settings'])));
  $('#s-removed').addEventListener('click', leave(removedModal));
  $('#s-check').addEventListener('click', leave(selfCheckModal));
  $('#s-backup').addEventListener('click', async () => {
    const r = await docuherence.writeBackup();
    if (r) { toast(`Backed up ${plural(r.documents, 'document')} with every version.`); docuherence.reveal(r.path); }
  });
  $('#s-restore').addEventListener('click', async () => {
    const r = await docuherence.readBackup();
    if (!r) return;
    await refresh();
    const added = r.restored.reduce((n, x) => n + (x.added || 0), 0);
    toast(r.failed.length
      ? `Restored ${plural(r.restored.length, 'document')}. ${plural(r.failed.length, 'document')} in the backup could not be read and ${r.failed.length === 1 ? 'was' : 'were'} left out.`
      : `Restored ${plural(r.restored.length, 'document')}, adding ${plural(added, 'version')} that ${added === 1 ? 'was' : 'were'} missing.`);
  });
  $('#s-verify').addEventListener('click', leave(verifyModal));
  $('#s-sync').addEventListener('click', async () => { await docuherence.setSyncFolder(); await refresh(); settingsModal(); });
  const off = $('#s-sync-off');
  if (off) off.addEventListener('click', async () => { await docuherence.clearSyncFolder(); await refresh(); settingsModal(); });
  $('#s-save').addEventListener('click', async () => {
    state.settings = await docuherence.setSettings({
      ...state.settings, theme: chosen.theme, colorVision: chosen.cv, textSize: chosen.size,
      editor: chosen.editor, markArrivals: chosen.marks === 'on', historyView: chosen.history,
      author: $('#s-name').value.trim(),
    });
    modalOnClose = null;
    applyTheme();
    closeModal();
    await refresh();
    toast('Settings saved');
  });
}

// Reads back everything kept and says, in words, whether it is all there.
async function verifyModal() {
  openModal('<h2>Checking your history</h2><p class="lead">Reading back every version of every document…</p>');
  const r = await docuherence.verify();
  const what = {
    missing: 'A version’s content is missing',
    damaged: 'A version’s content is damaged',
    'missing-earlier': 'A version names an earlier one that is not here',
    'copy-without-version': 'A copy points at a version that is not here',
  };
  openModal(`
    <h2>${r.problems.length ? 'Some of your history needs attention' : 'Your history is all there'}</h2>
    <p class="lead">Checked ${plural(r.documents, 'document')} and ${plural(r.versions, 'version')}. ${r.problems.length
      ? 'Nothing has been changed. If you have a backup, or a colleague holds the same document, restoring or receiving it again puts back what is missing.'
      : 'Every version is present, reads back correctly, and matches the fingerprint it was kept under.'}</p>
    ${r.problems.length ? `<ul class="problems">${r.problems.map(p => `<li><b>${esc(p.title)}</b>: ${what[p.what] || p.what}</li>`).join('')}</ul>` : ''}
    <div class="row"><button class="btn primary" data-close>Done</button></div>`);
}

// ---- Show me -----------------------------------------------------------------------
// A short guided walk through the parts of the window a Help topic is about.
// Each step dims the window and closes a clear circle on one part, ringed in
// a still blue ring with slow arcs traveling along it, while a pointer glides there
// and a card says what the part does, with Back and Next. The parts are named
// here once, with how to find each and a sentence about it, so Help and the
// welcome never depend on how the window is built. With motion reduced,
// everything is simply in place, with one still ring.

const TARGETS = {
  home: { label: 'Home', selector: '#btn-homenav', view: 'any', text: 'Home, at the top left, always brings you back to every document, wherever you are.', press: true },
  startCards: { label: 'Ways to start', selector: '.start-cards', view: 'home', text: 'Start here. Bring in a Word file you already have, start a blank one, open a file someone sent you, or practice with Jerry.' },
  receive: { label: 'Open a file someone sent', selector: '#start-receive', view: 'home', text: 'When a colleague sends you a .docu file, press this and choose it. Their work arrives with their name on it, and nothing of yours changes.', press: true },
  docGrid: { label: 'Your documents', selector: '.doc-list, .home-docs', view: 'home', text: 'Each row is one document: its title, how it begins, and who saved it last. The newest are at the top. Press one to open it.' },
  name: { label: 'Your name', selector: '#whoami', view: 'any', text: 'Your name goes on every version you save, so everyone can tell whose work is whose. Press it to change it.', press: true },
  sync: { label: 'Shared folder', selector: '#btn-sync', view: 'any', text: 'This says whether a shared folder is on. Press it to learn the two ways of working with other people.', press: true },
  help: { label: 'Help', selector: '#btn-help', view: 'any', text: 'Help has short guides like this one, and a Show me button on each.', press: true },
  settings: { label: 'Settings', selector: '#btn-settings', view: 'any', text: 'Settings holds your name, how things look, and the tools that keep everything safe, such as backups.', press: true },
  edit: { label: 'Edit', selector: '#a-open', view: 'doc', text: 'Edit opens the document in Word or the editor you chose. Work and save as you always do; each save is kept as a version.', press: true },
  page: { label: 'The page', selector: '.page [data-block]', view: 'doc', text: 'You can type straight onto the page. Click into any paragraph and change it, then press Save as a version. Parts that only Word can change, such as tables, are marked.' },
  save: { label: 'Save as a version', selector: '#canvas-save', view: 'doc', text: 'After typing on the page, press this to keep your changes as one version.', press: true },
  who: { label: 'Who wrote this?', selector: '#who-toggle', view: 'doc', text: 'Press this to see, beside every paragraph, who changed it last. Press a name to jump to that version.', press: true },
  nextstep: { label: 'The next step', selector: '.nextstep', view: 'doc', text: 'This line always says the most useful thing to do next, with a button that does it.' },
  history: { label: 'History', selector: '.panel', view: 'doc', panel: 'history', text: 'Every saved version is listed here, newest first. Press one to see what changed, give it a name, or go back to it.' },
  compare: { label: 'Compare two', selector: '#a-compare', view: 'doc', panel: 'history', text: 'Compare shows exactly what changed between any two versions, word by word, even if Track Changes was off.', press: true },
  comments: { label: 'Comments', selector: '[data-panel="comments"]', view: 'doc', text: 'Comments and a to do list for everyone on the document. They travel with it when you send it.', press: true },
  people: { label: 'People', selector: '[data-panel="people"]', view: 'doc', text: 'People shows who has worked on the document and whether anyone’s work is still waiting to be combined.', press: true },
  send: { label: 'Send to someone', selector: '#a-share', view: 'doc', text: 'This makes one file holding the document and every version. Send it any way you like.', press: true },
  driveAct: { label: 'What Jerry removed', selector: '#drive-act', view: 'doc', text: 'Press this to see the paragraph Jerry removed by mistake. Beside it, press Bring this back.', press: true },
  more: { label: 'More', selector: '#a-more', view: 'doc', text: 'Everything else lives here: renaming, separate copies, milestones, and removing a document.', press: true },
};

let walk = null;
let walkTimers = [];
// True while Show me itself is moving the window to the next part, so its
// own changes do not end it.
let walkBusy = false;

function walkVisible(target) {
  const el = document.querySelector(TARGETS[target].selector);
  if (!el) return null;
  const box = el.getBoundingClientRect();
  return box.width > 0 && box.height > 0 ? el : null;
}

// Gets the window ready for a part: Home for parts that live there, an open
// document for parts of a document, opening the most recent one, or the
// practice plan when there is no document of the person's own.
async function prepareFor(target) {
  const t = TARGETS[target];
  if (t.view === 'home' && state.selected) {
    if (!closeDocument()) return false;
  }
  if (t.view === 'doc' && !state.selected) {
    const recent = [...state.documents].filter(d => !d.archived && !d.practice).sort((a, b) => (b.latest?.ts || 0) - (a.latest?.ts || 0))[0];
    // With no document of their own yet, the practice plan stands in if there
    // is one; with none at all, the card describes the part in words.
    const practice = state.drive && state.documents.find(d => d.id === state.drive.docId);
    const pick = recent || practice;
    if (pick) await select(pick.id);
  }
  if (t.panel && state.panel !== t.panel) { state.panel = t.panel; renderMain(); }
  if (state.center !== 'page' && t.view === 'doc') { state.center = 'page'; renderMain(); }
  walkVisible(target)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return true;
}

async function showMe(steps, after = null) {
  if (!steps.length) return;
  closeModal();
  walk = { steps, index: 0, after, closed: false, hand: null };
  await walkTo(0);
}

async function walkTo(index) {
  if (!walk || index < 0 || index >= walk.steps.length) return;
  walk.index = index;
  walkBusy = true;
  let ready = false;
  try { ready = await prepareFor(walk.steps[index]); } finally { walkBusy = false; }
  if (!ready) { stopWalk(); return; }
  drawWalk(true);
}

function stopWalk() {
  walkTimers.forEach(clearTimeout);
  walkTimers = [];
  const then = walk && walk.after;
  walk = null;
  $('#walk').innerHTML = '';
  $('#walk').classList.remove('on');
  if (then) then();
}

const POINTER = 'M5 2l14 10-6.5 1.2 3.8 7.3-2.6 1.3-3.8-7.3L5 19z';

// The rings are drawn at the circle's true size rather than stretched from a
// square, so a traveling arc is the same fraction of the way round, with the
// same thickness, on a small button and on a wide row of cards. The ring
// layer sits 14 pixels outside the circle; the arcs run 4 pixels inside and
// outside the still ring.
function ringSvgs(w, h) {
  const W = w + 28, H = h + 28;
  const ring = (inset) => `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><ellipse cx="${W / 2}" cy="${H / 2}" rx="${Math.max(1, W / 2 - inset)}" ry="${Math.max(1, H / 2 - inset)}" pathLength="100"/></svg>`;
  return [ring(14), ring(18), ring(14), ring(10)].join('');
}
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// The same still line and traveling arcs as ringSvgs, along a rounded box.
function boxSvgs(w, h) {
  const W = w + 28, H = h + 28;
  const box = (inset) => `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><rect x="${inset}" y="${inset}" width="${Math.max(1, W - 2 * inset)}" height="${Math.max(1, H - 2 * inset)}" rx="${Math.max(4, 18 - (inset - 14))}" pathLength="100"/></svg>`;
  return [box(14), box(18), box(14), box(10)].join('');
}

function drawWalk(fresh) {
  if (!walk) return;
  const target = walk.steps[walk.index];
  const part = TARGETS[target];
  const el = walkVisible(target);
  const layer = $('#walk');
  layer.classList.add('on');
  // A part that is not on screen is described in words alone, in the middle.
  const box = el ? el.getBoundingClientRect() : { left: innerWidth / 2 - 60, top: innerHeight / 2 - 60, width: 120, height: 120 };
  const cx = box.left + box.width / 2;
  const cy = box.height > 220 ? box.top + 110 : box.top + box.height / 2;
  // A circle, or an oval for wide parts, with generous room, never smaller
  // than 96 pixels across, so even a small button is clear. A very tall part
  // is ringed at its top, where reading starts, rather than by an oval the
  // height of the window. The size is worked out once per step and kept, so
  // resizing the window moves the circle with its part but never stretches it.
  const sized = walk.sizes && walk.sizes[walk.index];
  const w = sized ? sized.w : Math.min(innerWidth * 0.9, Math.max(96, box.width * 1.18 + 28));
  const h = sized ? sized.h : Math.min(260, innerHeight * 0.5, Math.max(96, box.height * 1.35 + 28));
  walk.sizes = { ...(walk.sizes || {}), [walk.index]: { w, h } };
  const open = Math.hypot(innerWidth, innerHeight) * 2;
  const size = walk.closed || reducedMotion() ? { w, h } : { w: open, h: open };
  const below = cy + h / 2 + 210 < innerHeight;
  const count = walk.steps.length;
  const last = walk.index === count - 1;
  const handTo = { x: box.left + Math.min(box.width * 0.5, 160), y: box.top + Math.min(box.height * 0.55, 60) };
  const handAt = walk.hand || { x: innerWidth / 2, y: innerHeight * 0.75 };
  layer.innerHTML = `
    <div class="iris${walk.closed ? ' is-closed' : ''}" data-style="left:${cx - size.w / 2}px;top:${cy - size.h / 2}px;width:${size.w}px;height:${size.h}px">
      <div class="walk-gyro" aria-hidden="true">${ringSvgs(w, h)}</div>
    </div>
    <div class="walk-hand" aria-hidden="true" data-style="left:${handAt.x}px;top:${handAt.y}px"><svg viewBox="0 0 24 24" width="42" height="42"><path d="${POINTER}"/></svg><span class="walk-press"></span></div>
    <div class="walk-card" role="dialog" aria-modal="true" aria-label="Show me: ${esc(part.label)}" data-style="left:${Math.max(12, Math.min(innerWidth - 372, cx - 180))}px;top:${below ? cy + h / 2 + 16 : Math.max(12, cy - h / 2 - 196)}px">
      ${count > 1 ? `<p class="walk-count">Step ${walk.index + 1} of ${count}</p>` : ''}
      <h2 class="walk-title">${esc(part.label)}</h2>
      <p class="walk-text">${esc(forThisMachine(part.text))}</p>
      <div class="walk-buttons">
        <button class="btn quiet" id="walk-back"${walk.index ? '' : ' hidden'}>${icon('back')}Back</button>
        <button class="btn quiet" id="walk-stop">Stop</button>
        <button class="btn primary" id="walk-next">${last ? 'Done' : 'Next'}</button>
      </div>
    </div>`;
  $('#walk-back').addEventListener('click', () => walkTo(walk.index - 1));
  $('#walk-stop').addEventListener('click', stopWalk);
  $('#walk-next').addEventListener('click', () => (last ? stopWalk() : walkTo(walk.index + 1)));
  if (!fresh) return;
  walkTimers.forEach(clearTimeout);
  walkTimers = [];
  const reduce = reducedMotion();
  // The circle starts wide open and closes once the first step is placed, so
  // the move from the edges of the window to the part is seen. Later steps
  // glide from part to part.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!walk) return;
    walk.closed = true;
    walk.hand = handTo;
    const iris = $('#walk .iris');
    if (iris) {
      iris.classList.add('is-closed');
      Object.assign(iris.style, { left: `${cx - w / 2}px`, top: `${cy - h / 2}px`, width: `${w}px`, height: `${h}px` });
    }
    const hand = $('#walk .walk-hand');
    if (hand) Object.assign(hand.style, { left: `${handTo.x}px`, top: `${handTo.y}px` });
  }));
  walkTimers.push(setTimeout(() => $('#walk .walk-card')?.classList.add('is-on'), reduce ? 0 : 650));
  walkTimers.push(setTimeout(() => $('#walk-next')?.focus(), reduce ? 0 : 660));
  if (part.press && !reduce) walkTimers.push(setTimeout(() => $('#walk .walk-hand')?.classList.add('is-pressing'), 900));
}

window.addEventListener('resize', () => { if (walk) drawWalk(false); });

// ---- Checking that it works ------------------------------------------------------------
// One place that answers "is Docuherence working properly on my computer?"
// The first part plays a short story between two invented people, Ada and
// Ben, using the application's own code in a private scratch folder, and
// compares every outcome with the answer written down in advance. The second
// part is a test drive in the real window: Jerry Garcia, an invented
// colleague, shares a practice document and works on it alongside the person,
// answering what they do, while every step is checked. The person's own
// documents are never read or changed by either part.

let selfCheck = null;

function checkMark(status) {
  if (status === 'passed') return `<span class="ck ok" aria-hidden="true">${icon('check')}</span>`;
  if (status === 'failed') return `<span class="ck bad" aria-hidden="true">${icon('close')}</span>`;
  if (status === 'running') return '<span class="ck run" aria-hidden="true"></span>';
  if (status === 'untried') return '<span class="ck untried" aria-hidden="true"></span>';
  return '<span class="ck idle" aria-hidden="true"></span>';
}

const STATUS_WORDS = {
  passed: 'Works', failed: 'Did not work', skipped: 'Not reached', running: 'Checking',
  idle: 'Waiting', waiting: 'Not yet', untried: 'Not tried',
};

function checkRows(rows) {
  return `<ol class="checklist">${rows.map(r => `<li class="${r.status}">${checkMark(r.status)}
    <span class="ck-title">${esc(r.title)}</span><span class="ck-word">${STATUS_WORDS[r.status] || ''}</span>
    ${r.detail ? `<span class="ck-detail">${esc(r.detail)}</span>` : ''}</li>`).join('')}</ol>`;
}

function selfCheckModal() {
  const outcome = selfCheck && selfCheck.outcome;
  const rows = outcome ? outcome.results : [];
  const d = state.drive;
  const summary = !outcome ? ''
    : outcome.passed
      ? `<p class="verdict-line ok">${icon('check')}Everything works as intended. ${plural(rows.length, 'check')} passed in ${(outcome.ms / 1000).toFixed(1)} seconds.</p>`
      : `<p class="verdict-line bad">${icon('close')}Something did not work as intended. The first problem is marked below. Please save the result and send it with your report, so it can be put right.</p>`;
  openModal(`
    <h2>Check that Docuherence works</h2>
    <p class="lead">Two parts, and neither one opens or changes any of your own documents. The first is quick and automatic. The second lets you try Docuherence for real with a made up colleague, and checks every step as you go.</p>
    <h3>Part 1: a quick check of everything inside</h3>
    <p class="hint">About a second. Two made up people share a made up document in a private scratch folder, and each result is compared with the exact answer it should give.</p>
    ${rows.length ? checkRows(rows) : ''}
    ${summary}
    <div class="choice">
      <button class="btn primary" id="sc-run">${outcome ? 'Run the quick check again' : 'Start the quick check'}</button>
      ${outcome || d ? '<button class="btn" id="sc-save">Save the result</button>' : ''}
    </div>
    <h3>Part 2: a test drive with Jerry</h3>
    <p class="hint">About five minutes, in the real window. Jerry Garcia shares a short picnic plan with you as <b>${esc(DRIVE_TITLE)}</b> and works on it at the same time, answering what you do: he changes the line you changed, and later loses a paragraph for you to bring back. You use ${esc(editorName())} or the page, exactly as you will with real work.</p>
    ${d ? checkRows(d.checks) : ''}
    <div class="choice">
      <button class="btn${outcome ? ' primary' : ''}" id="sc-drive">${!d ? 'Start the test drive' : d.stage === 'done' ? 'Take another test drive' : 'Carry on with the test drive'}</button>
    </div>
    <div class="row"><button class="btn" data-close>Close</button></div>`, null, { wide: true });
  $('#sc-run').addEventListener('click', runSelfCheck);
  $('#sc-save')?.addEventListener('click', saveCheckResult);
  $('#sc-drive').addEventListener('click', () => (d && d.stage !== 'done' ? openDrive() : startTestDrive('guided')));
}

const DRIVE_TITLE = 'Sample: Test Drive';

async function saveCheckResult() {
  const outcome = (selfCheck && selfCheck.outcome) || { passed: false, results: [], ms: 0, platform: '', node: '' };
  const p = await docuherence.saveSelfTest(outcome);
  if (p) { toast('Saved the result.'); docuherence.reveal(p); }
}

async function runSelfCheck() {
  selfCheck = { ...(selfCheck || {}), outcome: null };
  $('#sc-run').disabled = true;
  $('#sc-run').textContent = 'Checking…';
  const outcome = await docuherence.runSelfTest();
  selfCheck.outcome = outcome;
  modalOnClose = null;
  selfCheckModal();
  $('#sc-run')?.focus();
}

// ---- The test drive ---------------------------------------------------------------
// A strip above the page while the practice document is open: Jerry, what he
// last said, what he is doing right now, the one thing to do next with a
// Show me that points at it, and the checks so far. It sits in the flow of
// the page rather than over it, so nothing it says hides the controls it
// names.

// Each step of the practice: a name, what to do right now (which changes
// with where the person is), why it matters, and the controls to ring, best
// first. The first that is on screen and pressable is the one ringed.
const firstPara = () => document.querySelectorAll('.page [data-block]')[1] || document.querySelector('.page [data-block]');
const DRIVE_STEPS = {
  save: {
    n: 1, title: 'Make a change', show: ['page', 'save', 'edit'],
    ring: () => ['#canvas-save:not([disabled])', firstPara],
    why: 'Every save becomes a version, kept with your name and the time, so you can always go back.',
    text: () => (state.pending && state.pending.size
      ? 'Your change shows underlined and struck through until you save. Now press <b>Save as a version</b>, just above the page.'
      : `Click into the second line on the page and change a word or two, such as the time. Prefer ${esc(editorName())}? Press <b>Edit</b>, change it there, and save.`),
  },
  jerry1: {
    n: 2, title: 'Jerry answers', show: [], ring: () => ['.dochead .livechip'],
    why: 'When someone else is working on a document, you see it beside the title.',
    text: () => 'Nothing to do but watch. Jerry is reading your change and writing in his own copy.',
  },
  combine: {
    n: 2, title: 'Bring Jerry’s work in', show: ['nextstep'], ring: () => ['[data-next="combine"]'],
    why: 'His copy waits beside yours and has not touched your work. Combining keeps everything from both of you.',
    text: () => 'Jerry sent his copy. Press <b>Combine it in</b>, on the line just above the page.',
  },
  decide: {
    n: 3, title: 'Settle a disagreement', show: ['nextstep'],
    ring: () => ['#settle-save:not([disabled])', '.settle-card:not(.decided)', '[data-next="settle"]'],
    why: 'Where two people changed the same words, Docuherence keeps both and lets you choose. Nothing is thrown away.',
    text: () => (state.center === 'settle'
      ? 'Read the line both ways. Choose <b>Keep this</b> for your wording or <b>Use this</b> for Jerry’s, then press <b>Save my decisions</b>.'
      : 'You and Jerry changed the same line. Press <b>Decide now</b>, on the line just above the page.'),
  },
  who: {
    n: 4, title: 'See who wrote what', show: ['who'], ring: () => ['#who-toggle'],
    why: 'Every paragraph remembers who last changed it, even after work is combined.',
    text: () => 'Press <b>Who wrote this?</b> just above the page. A colored mark appears beside each paragraph.',
  },
  jerry2: {
    n: 5, title: 'A mistake arrives', show: [], ring: () => ['.dochead .livechip'],
    why: 'Mistakes happen when people work together. Here is how you recover from one.',
    text: () => 'Nothing to do but watch. Jerry is tidying up his copy.',
  },
  lost: {
    n: 5, title: 'A mistake arrives', show: ['nextstep'], ring: () => ['[data-next="combine"]'],
    why: 'Mistakes happen when people work together. Here is how you recover from one.',
    text: () => 'Jerry’s tidied copy is waiting. Press <b>Combine it in</b>, on the line just above the page.',
  },
  bring: {
    n: 6, title: 'Bring it back', show: ['driveAct'], act: 'Show what Jerry removed', ring: () => ['.bring', '#drive-act'],
    why: 'Nothing is ever truly gone. Any paragraph can come back from an older version, word for word.',
    text: () => (state.center === 'compare'
      ? 'The missing paragraph is marked as removed. Press <b>Bring this back</b> beside it.'
      : 'Press <b>Show what Jerry removed</b> to see the paragraph he lost.'),
  },
};
const STEP_NAMES = ['Make a change', 'Bring Jerry’s work in', 'Settle a disagreement', 'See who wrote what', 'A mistake arrives', 'Bring it back'];

// The guide for the current step: where it sits among the six, what to do,
// and why it matters.
function driveGuide(d, step) {
  const dots = STEP_NAMES.map((name, i) => {
    const k = i + 1;
    const cls = k < step.n ? 'done' : k === step.n ? 'now' : '';
    return `<li class="${cls}" title="${esc(name)}"><span class="sr-only">${esc(name)}${k < step.n ? ', done' : k === step.n ? ', now' : ''}</span></li>`;
  }).join('');
  const just = state.driveJust ? `<p class="drive-just">${icon('check')}Done: ${esc(state.driveJust)}</p>` : '';
  return `<div class="drive-guide">
    <ol class="drive-dots" aria-label="Step ${step.n} of 6">${dots}</ol>
    <div class="drive-guide-text">
      ${just}
      <p class="drive-step-title">Step ${step.n} of 6: ${esc(step.title)}</p>
      <p class="drive-text">${step.text()}</p>
      <p class="drive-why">${esc(step.why)}</p>
    </div>
    <span class="drive-buttons">${step.act ? `<button class="btn small primary" id="drive-act">${step.act}</button>` : ''}
      ${step.show.length ? '<button class="btn small" id="drive-show">Show me</button>' : ''}</span>
  </div>`;
}

function driveStrip() {
  const d = state.drive;
  if (!d || d.docId !== state.selected) return '';
  const done = d.stage === 'done';
  const guided = d.mode !== 'explore';
  const step = DRIVE_STEPS[d.stage];
  const checked = d.checks.filter(c => c.status !== 'waiting').length;
  const failed = d.checks.filter(c => c.status === 'failed').length;
  const untried = d.checks.filter(c => c.status === 'untried').length;
  const verdict = failed
    ? `<p class="verdict-line bad">${icon('close')}${plural(failed, 'step')} did not work as intended. Please save the result and send it with your report, so it can be put right.</p>`
    : `<p class="verdict-line ok">${icon('check')}You tried everything that matters, and it all works${untried ? `, apart from ${plural(untried, 'step')} you did another way, which ${untried === 1 ? 'was' : 'were'} not tried` : ''}.</p>`;
  let body;
  if (done) {
    body = `<div class="drive-do">${verdict}
      <span class="drive-buttons"><button class="btn small" id="drive-save">Save the result</button>
      <button class="btn small primary" id="drive-remove">Finish</button></span></div>`;
  } else if (guided || state.driveHint) {
    body = driveGuide(d, step);
  } else {
    body = `<div class="drive-do"><span class="drive-text">You are exploring on your own. Jerry answers whatever you do.</span>
      <span class="drive-buttons"><button class="btn small" id="drive-hint">Give me a hint</button></span></div>`;
  }
  return `<section class="drive${done ? ' done' : ''}${guided ? ' guided' : ''}" id="drive" aria-label="Practice with ${esc(d.friend)}">
    <div class="drive-top">
      ${avatar(d.friend)}
      <div class="drive-say" aria-live="polite">
        <p class="drive-who"><b>${esc(d.friend)}</b>${d.busy
          ? `<span class="drive-busy"><span class="pulse" aria-hidden="true"></span>${esc(d.busy)}</span>`
          : `<span class="drive-tag">${guided ? 'Guided practice' : 'Practice'}</span>`}</p>
        <p class="drive-line">${esc(d.says)}</p>
      </div>
      <div class="drive-tools">
        <button class="btn small quiet" id="drive-checks" aria-expanded="${state.driveOpen || done}">${checked} of ${d.checks.length} checked</button>
        ${done ? '' : `<button class="btn small quiet" id="drive-mode">${guided ? 'Explore on my own' : 'Guide me'}</button>`}
        <button class="btn small quiet" id="drive-end">${done ? 'Finish' : 'Stop practicing'}</button>
      </div>
    </div>
    ${body}
    ${state.driveOpen || done ? checkRows(d.checks) : ''}
  </section>`;
}

// ---- The ring on the next control --------------------------------------------------
// While practicing with the guide, the same calm ring Show me uses sits on the
// one control to press next and follows it as the window changes. It never
// dims or covers anything and takes no clicks, so the person simply presses
// the control inside it.
function beaconTarget() {
  const d = state.drive;
  if (!d || d.docId !== state.selected || d.stage === 'done') return null;
  if (d.mode === 'explore' && !state.driveHint) return null;
  if ($('#scrim')?.classList.contains('open') || $('#walk')?.classList.contains('on')) return null;
  const step = DRIVE_STEPS[d.stage];
  for (const want of (step && step.ring ? step.ring() : [])) {
    const el = typeof want === 'function' ? want() : document.querySelector(want);
    if (!el || !el.isConnected) continue;
    const r = el.getBoundingClientRect();
    if (r.width && r.height && r.bottom > 0 && r.top < innerHeight) return el;
  }
  return null;
}

// The ring follows its control only while there is one to ring, so nothing
// keeps running once practice is over or out of sight.
let beaconLoop = null;
function placeBeacon() {
  let b = document.getElementById('beacon');
  const el = beaconTarget();
  if (!el) {
    b?.remove();
    clearInterval(beaconLoop);
    beaconLoop = null;
    return;
  }
  if (!beaconLoop) beaconLoop = setInterval(placeBeacon, 400);
  if (!b) {
    b = document.createElement('div');
    b.id = 'beacon';
    b.setAttribute('aria-hidden', 'true');
    document.body.appendChild(b);
  }
  const r = el.getBoundingClientRect();
  // Sized as Show me sizes its circle, so a button's corners sit inside the
  // ring rather than poking through it.
  // A large part, such as a whole card, gets a rounded box that follows its
  // edges instead, since an oval wide enough to hold it would cross its text.
  const big = r.height > 72;
  const w = big ? r.width + 16 : Math.min(innerWidth * 0.95, r.width * 1.12 + 28);
  const h = big ? r.height + 16 : r.height * 1.3 + 24;
  const key = `${Math.round(w)}x${Math.round(h)}${big ? 'b' : ''}`;
  if (b.dataset.key !== key) {
    b.innerHTML = `<div class="walk-gyro">${big ? boxSvgs(w, h) : ringSvgs(w, h)}</div>`;
    b.dataset.key = key;
  }
  b.style.left = `${r.left + r.width / 2 - w / 2}px`;
  b.style.top = `${r.top + r.height / 2 - h / 2}px`;
  b.style.width = `${w}px`;
  b.style.height = `${h}px`;
}
window.addEventListener('resize', placeBeacon);
document.addEventListener('scroll', placeBeacon, true);

// ---- Starting to practice ------------------------------------------------------
// One practice plan at a time. The choice is between being guided through it
// and exploring on one's own; Jerry works alongside either way.
function practiceModal() {
  const d = state.drive;
  const under = d && d.stage !== 'done' && state.documents.some(x => x.id === d.docId);
  openModal(`
    <h2>Practice with Jerry</h2>
    <p class="lead">Jerry Garcia is a made up colleague. He shares a short picnic plan with you and works on it at the same time, answering whatever you do. You will make a change, settle a disagreement with him, and rescue a paragraph he loses. Nothing here can touch your own documents.</p>
    ${under ? `<button class="choice-card wide-card" id="pr-carry">
      <span class="cc-icon" aria-hidden="true">${icon('undo')}</span>
      <span><b>Carry on where you left off</b><span>Step ${DRIVE_STEPS[d.stage].n} of 6: ${esc(DRIVE_STEPS[d.stage].title.toLowerCase())}.</span></span></button>` : ''}
    <div class="choice-cards">
      <button class="choice-card" data-mode="guided">
        <span class="cc-icon" aria-hidden="true">${icon('help')}</span>
        <b>${under ? 'Start over with the guide' : 'Guide me, step by step'}</b>
        <span>A ring shows you each button to press, with what it does and why. About five minutes, and the best way to begin.</span>
      </button>
      <button class="choice-card" data-mode="explore">
        <span class="cc-icon" aria-hidden="true">${icon('sample')}</span>
        <b>${under ? 'Start over on my own' : 'Let me explore on my own'}</b>
        <span>Jerry still works alongside you and answers what you do. Ask for a hint whenever you like.</span>
      </button>
    </div>
    ${under ? '<p class="hint">Starting over clears your current practice plan and begins a fresh one.</p>' : ''}
    <div class="row"><button class="btn" data-close>Not now</button></div>`, null, { wide: true });
  $('#pr-carry')?.addEventListener('click', openDrive);
  document.querySelectorAll('#modal [data-mode]').forEach(b => b.addEventListener('click', () => startTestDrive(b.dataset.mode)));
}

async function startTestDrive(mode = 'guided') {
  if (!state.settings.author) {
    closeModal();
    nameModal(() => startTestDrive(mode));
    return;
  }
  closeModal();
  try {
    const docId = await docuherence.startDrive(mode);
    state.driveOpen = false;
    state.driveHint = false;
    state.driveJust = null;
    await refresh();
    await select(docId);
  } catch {
    toast('Practice could not be started. Please try again.');
  }
}

async function openDrive() {
  closeModal();
  if (state.drive) await select(state.drive.docId);
}

function endDriveModal(done) {
  openModal(`
    <h2>${done ? 'Finish practicing' : 'Stop practicing?'}</h2>
    <p class="lead">${done ? 'Thanks for practicing with Jerry.' : 'Jerry stops working on the plan.'} The practice plan is cleared when you finish, so the next practice always starts fresh. If you would like to keep it, keep a copy: it will appear under Your documents, as a document of your own.</p>
    <div class="row">
      <button class="btn" data-close>${done ? 'Not yet' : 'Keep practicing'}</button>
      <button class="btn" id="de-copy">Keep a copy, then finish</button>
      <button class="btn primary" id="de-end">Finish</button>
    </div>`);
  const end = async (copy) => {
    closeModal();
    let kept = null;
    if (copy) kept = await docuherence.keepPracticeCopy().catch(() => null);
    await docuherence.endDrive(true);
    state.drive = null;
    state.selected = null;
    state.detail = null;
    await refresh();
    toast(kept ? `Kept a copy as “${kept.title}”. You will find it under Your documents.` : 'Practice is finished. Start again any time from Home.');
  };
  $('#de-copy').addEventListener('click', () => end(true));
  $('#de-end').addEventListener('click', () => end(false));
}

// Handles the strip's own buttons. Returns whether the click was one of them.
async function driveClick(t, det) {
  if (!t.closest('#drive')) return false;
  const d = state.drive;
  if (!d) return true;
  if (t.closest('#drive-checks')) {
    state.driveOpen = !state.driveOpen;
    renderMain();
    // The button is drawn afresh, so focus goes back to it rather than being
    // lost to the page.
    $('#drive-checks')?.focus();
    return true;
  }
  if (t.closest('#drive-end')) { endDriveModal(d.stage === 'done'); return true; }
  if (t.closest('#drive-mode')) {
    state.driveHint = false;
    state.drive = await docuherence.setDriveMode(d.mode === 'explore' ? 'guided' : 'explore');
    renderMain();
    return true;
  }
  if (t.closest('#drive-hint')) { state.driveHint = true; renderMain(); return true; }
  if (t.closest('#drive-save')) { await saveCheckResult(); return true; }
  if (t.closest('#drive-remove')) { endDriveModal(true); return true; }
  if (t.closest('#drive-show')) { const step = DRIVE_STEPS[d.stage]; if (step) showMe(step.show); return true; }
  if (t.closest('#drive-act') && d.lostFrom) {
    // The paragraph is shown against the page as it stands, so Bring this
    // back puts it into the version on the page.
    const headId = det.branches[det.head];
    state.compareResult = { pair: [d.lostFrom, headId], result: await docuherence.compare(state.selected, d.lostFrom, headId) };
    state.center = 'compare';
    renderMain();
    return true;
  }
  return true;
}

// ---- Help ---------------------------------------------------------------------------
// Task by task, one action per step with what to expect after it. People
// learn software by doing real tasks with brief, concrete direction rather
// than by reading about concepts (Carroll, 1990), and they consult help
// reluctantly and briefly (Novick and Ward, 2006), so each guide is short and
// opens with a Show me that points at the real controls.

const GUIDES = [
  {
    id: 'start', icon: 'home', title: 'Get started', show: ['startCards', 'name', 'docGrid'],
    steps: [
      ['On Home, press <b>Bring in a Word file</b> and choose your document.', 'It appears under Your documents with its first version kept. The file you chose is never changed.'],
      ['Press your name at the top right, or <b>Add your name</b>, and type it.', 'Your name goes on every version you save, so others can tell whose work is whose.'],
      ['Press the document under Your documents to open it. The one you worked on last is offered first, at the top of Home.', 'The page fills the window, with its history beside it. <b>Home</b>, at the top left, always brings you back.'],
    ],
  },
  {
    id: 'versions', icon: 'clock', title: 'Keep and use versions', show: ['edit', 'page', 'history', 'compare'],
    steps: [
      ['Press <b>Edit</b> to open the document in Word or your chosen editor.', 'Write and save as you always do. Every save appears in History as a new version, with your name and the time.'],
      ['Or click any paragraph on the page, type, then press <b>Save as a version</b>.', 'Until you save, added words show underlined and removed words struck through, so you can see what you changed. <b>Undo my typing</b> puts the page back if you change your mind.'],
      ['In History, press any version and then <b>What changed here</b>.', 'The differences fill the middle of the window: new words underlined, removed words struck through.'],
      ['To go back, press an older version and then <b>Go back to this version</b>.', 'It returns as the newest version. Every version in between is still kept.'],
      ['To bring back only one paragraph, press <b>Compare with the page</b> on an older version, then <b>Bring this back</b> beside the paragraph.', 'Only that paragraph changes, and the result is kept as a new version.'],
    ],
  },
  {
    id: 'send', icon: 'send', title: 'Work with someone by sending a file', show: ['send', 'receive', 'people', 'nextstep'],
    steps: [
      ['Press <b>Send to someone</b>.', 'Docuherence saves one file ending in .docu, holding the document and every version.'],
      ['Send that file any way you like: AirDrop, email, a message, a USB stick.', 'Nothing else leaves your Mac.'],
      ['They press <b>Open a file someone sent</b> on their Home, work, save, and send it back to you the same way.', 'Their saves are kept under their name, in their own copy. Your work is untouched.'],
      ['You press <b>Open a file someone sent</b> and choose their file.', 'The line above the page says their work is waiting. Press <b>Combine it in</b>.'],
      ['If you both changed the same words, press <b>Decide now</b>.', 'Each place is shown both ways. Choose one reading for each, then <b>Save my decisions</b>.'],
    ],
  },
  {
    id: 'folder', icon: 'folder', title: 'Work together through a shared folder', show: ['name', 'sync'],
    steps: [
      ['Add your name, then press <b>Shared folder off</b> at the top and <b>Choose a shared folder</b>.', 'Pick a folder everyone can reach: a network drive, or one iCloud Drive, Dropbox, or OneDrive keeps in step.'],
      ['Each colleague does the same on their own computer, choosing the same folder.', 'Work now travels about twice a minute, with no account and no server.'],
      ['Work as usual.', 'When someone is editing a document, you see it beside its name. Their work arrives under their name.'],
      ['If you both worked at the same time, the line above the page says so.', 'Press <b>Combine it in</b>, and decide on anything you both changed.'],
    ],
  },
  {
    id: 'decide', icon: 'merge', title: 'Decide on changes', show: ['nextstep', 'page'],
    steps: [
      ['When the line above the page says changes are waiting, press <b>Decide now</b>.', 'Each change is shown as it was and with the change, with the name of who made it.'],
      ['Press <b>Keep this</b> or <b>Use this</b> under the reading you want, for each change.', 'Nothing is written yet, so you can change your mind.'],
      ['Press <b>Save my decisions</b>.', 'The result is kept as a new version. Every earlier version stays as it was.'],
      ['Prefer Word? Press <b>Edit</b> and use Accept and Reject there.', 'Your save in Word is kept as a version too.'],
    ],
  },
  {
    id: 'who', icon: 'who', title: 'Find who wrote what', show: ['who', 'history'],
    steps: [
      ['On the page, press <b>Who wrote this?</b>', 'Each paragraph shows the mark of the person who changed it last.'],
      ['Rest the pointer on a mark.', 'It says who, and how long ago.'],
      ['Press a mark.', 'History opens at that version, ready to compare or go back to.'],
    ],
  },
  {
    id: 'review', icon: 'import', title: 'Send to someone without Docuherence', show: ['history'],
    steps: [
      ['In History, press the version to send, then <b>Save as a Word file</b>.', 'A plain Word file is saved, with none of your history inside it.'],
      ['Send that file to your reviewer.', 'They can change it in any app that edits Word files.'],
      ['When it comes back, press the same version and then <b>Add a returned copy</b>, and choose their file.', 'Their changes arrive as a copy of their own, grown from exactly the version they were sent.'],
      ['Open the People tab and press <b>Combine</b>.', 'Their work joins yours like anyone else’s.'],
    ],
  },
  {
    id: 'safe', icon: 'shield', title: 'Keep everything safe', show: ['settings', 'more'],
    steps: [
      ['Open <b>Settings</b> and press <b>Back up everything</b>.', 'One file holds every document and every version. Keep it on another drive or in cloud storage.'],
      ['To restore, press <b>Restore from a backup</b> and choose that file.', 'Anything missing comes back. Nothing you have is overwritten.'],
      ['Removed a document by mistake? On Home, press <b>Recently removed</b> below Your documents, then <b>Bring back</b>.', 'Removed documents wait there for 30 days.'],
      ['Press <b>Check my history</b> in Settings at any time.', 'Every version is read back and checked, and anything missing is named.'],
      ['To be sure Docuherence itself works, open Help and press <b>Check that Docuherence works</b>, then <b>Start the quick check</b>.', 'Every important part is tried in about a second and marked Works or Did not work. None of your documents are touched.'],
      ['For the full picture, press <b>Start the test drive</b> in the same window, or <b>Practice with Jerry</b> on Home.', 'Jerry, a made up colleague, shares a practice plan and works on it with you for about five minutes, answering what you do. Choose to be guided step by step or to explore on your own. Each step is checked as you go.'],
    ],
  },
];

function helpModal() {
  openModal(`
    <h2>Help</h2>
    <p class="lead">Pick what you want to do. Each guide is a few short steps, and <b>Show me</b> points at the real buttons.</p>
    <button class="check-card" id="h-check"><span class="guide-icon" aria-hidden="true">${icon('shield')}</span><b>Check that Docuherence works</b><span>One button tries every important part and says plainly whether each works. Nothing of yours is touched.</span></button>
    <div class="guide-cards">
      ${GUIDES.map(g => `<button class="guide-card" data-guide="${g.id}"><span class="guide-icon" aria-hidden="true">${icon(g.icon)}</span><b>${g.title}</b><span>${plural(g.steps.length, 'step')}</span></button>`).join('')}
    </div>
    <h3>Quick answers</h3>
    <ul class="answers">
      <li><b>Is Docuherence working properly?</b> Press <b>Check that Docuherence works</b> above. It tries everything in about a second and tells you plainly.</li>
      <li><b>I saved but no new version appeared.</b> A save that changes nothing is not kept twice. If your editor lost the file, press Edit again.</li>
      <li><b>Why are some words underlined or struck through?</b> Those are changes waiting for your decision. Press <b>Decide now</b> in the line above the page.</li>
      <li><b>What is a copy?</b> A separate line of versions of the same document, usually one per person, so two people never write over each other. <b>Combine</b> brings one copy’s work into another.</li>
      <li><b>Which editors work?</b> Microsoft Word, LibreOffice, OnlyOffice, and WPS Office. Choose one with the small arrow beside Edit.</li>
      <li><b>Where is everything kept?</b> In one folder on ${forThisMachine('this Mac')}. Nothing goes anywhere unless you send it yourself.</li>
    </ul>
    <div class="help-section">
      <h3>About</h3>
      <p class="privacy">Docuherence runs entirely on ${forThisMachine('this Mac')}. It has no server, no account, and no network code.</p>
      <p>Docuherence ${esc(APP_VERSION || '')} Beta. Copyright Abhik Roy. Shared under the PolyForm Noncommercial License 1.0.0, which allows any noncommercial use, including personal study, research, teaching, and use by charities, schools, public bodies, and government.</p>
      <div class="choice"><button class="btn" id="h-license">Read the full license</button><button class="btn" id="h-latest">Get the latest version</button></div>
    </div>
    <div class="row"><button class="btn primary" data-close>Close</button></div>`, null, { wide: true });
  $('#modal').querySelectorAll('[data-guide]').forEach(b => b.addEventListener('click', () => guideModal(b.dataset.guide)));
  $('#h-license').addEventListener('click', () => licenseModal());
  $('#h-check').addEventListener('click', selfCheckModal);
  $('#h-latest').addEventListener('click', () => docuherence.openLatestRelease());
}

function guideModal(id) {
  const g = GUIDES.find(x => x.id === id);
  const names = g.show.map(t => TARGETS[t].label);
  openModal(`
    <button class="btn quiet small" id="g-back">${icon('back')}All help</button>
    <h2>${esc(g.title)}</h2>
    <div class="show-me">
      <button class="show-me-link" id="g-show"><span class="show-me-dot" aria-hidden="true"></span>Show me</button>
      <span class="show-me-parts">${names.length > 1 ? `${plural(names.length, 'step')}: ${esc(names.join(', '))}` : esc(names[0])}</span>
    </div>
    <ol class="guide-steps">
      ${g.steps.map(([doIt, see]) => `<li><div class="g-do">${forThisMachine(doIt)}</div><div class="g-see">${forThisMachine(see)}</div></li>`).join('')}
    </ol>
    <div class="row"><button class="btn primary" data-close>Done</button></div>`, null, { wide: true });
  $('#g-back').addEventListener('click', helpModal);
  $('#g-show').addEventListener('click', () => showMe(g.show, () => guideModal(id)));
}

// The full license text, read from the copy that ships inside the application,
// so what is shown is what governs.
async function licenseModal() {
  const text = await docuherence.readLicense();
  openModal(`
    <h2>License</h2>
    <p class="lead">PolyForm Noncommercial License 1.0.0. Copyright Abhik Roy.</p>
    ${text ? `<pre class="license-text">${esc(text)}</pre>` : '<p>The license file is missing from this copy of the application.</p>'}
    <div class="row"><button class="btn primary" data-close>Close</button></div>`, null, { wide: true });
}

// ---- Welcome ----------------------------------------------------------------------
// Four short slides, shown once on first run and available again from
// Settings. Each is one picture and one sentence; the last offers a walk
// around the real window or the practice document.

const TOUR = [
  { art: 'stack', h: 'Every version of your document, kept', p: 'Docuherence keeps every save of your Word documents, on your own Mac. Nothing is sent anywhere unless you send it yourself.' },
  { art: 'autosave', h: 'Write the way you always do', p: 'Open a document in Word, or type right on the page here. Each save is kept as a version with your name and the time, and you can go back to any of them.' },
  { art: 'threads', h: 'Work with others, safely', p: 'Send someone the document as one file, or share a folder. Their work comes back beside yours with their name on it. Where you both changed the same words, you choose.' },
  { art: 'calm', h: 'Ready when you are', p: 'Take a short walk around the window, or practice with Jerry, a made up colleague who works on a plan alongside you. Nothing you do there can harm your own work.' },
];

let tourStep = 0;

function openTour() {
  tourStep = 0;
  renderTour();
}

function renderTour() {
  const s = TOUR[tourStep];
  const last = tourStep === TOUR.length - 1;
  openModal(`
    <div class="tour">
      <div class="tour-art art-${s.art}" aria-hidden="true">${tourArt(s.art)}</div>
      <h2>${forThisMachine(s.h)}</h2>
      <p class="tour-p">${forThisMachine(s.p)}</p>
      <div class="tour-dots" role="group" aria-label="Welcome progress">
        ${TOUR.map((_, i) => `<button class="dot${i === tourStep ? ' on' : ''}" data-dot="${i}" aria-label="Slide ${i + 1} of ${TOUR.length}"${i === tourStep ? ' aria-current="step"' : ''}></button>`).join('')}
      </div>
      <div class="row tour-row">
        <button class="btn quiet" id="tour-skip">Skip</button>
        <span class="spacer"></span>
        ${tourStep > 0 ? '<button class="btn" id="tour-back">Back</button>' : ''}
        ${last
          ? `<button class="btn" id="tour-demo">${icon('sample')}Practice with Jerry</button>
             <button class="btn primary" id="tour-walk">Show me around</button>`
          : '<button class="btn primary" id="tour-next">Next</button>'}
      </div>
    </div>`, () => finishTour());
  const go = (n) => { tourStep = n; modalOnClose = null; renderTour(); };
  $('#modal').querySelectorAll('[data-dot]').forEach(d => d.addEventListener('click', () => go(Number(d.dataset.dot))));
  $('#tour-skip').addEventListener('click', closeModal);
  const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
  on('#tour-back', () => go(tourStep - 1));
  on('#tour-next', () => go(tourStep + 1));
  on('#tour-walk', () => { closeModal(); showMe(['startCards', 'name', 'sync', 'help']); });
  on('#tour-demo', async () => { closeModal(); await openPractice(); });
}

// Marks the welcome as seen so it greets a person exactly once.
async function finishTour() {
  if (state.settings && !state.settings.tourSeen) {
    state.settings = await docuherence.setSettings({ ...state.settings, tourSeen: true });
  }
}

function openPractice() {
  practiceModal();
}

// The pictures are small scenes built from plain elements and animated in
// CSS, so they stay crisp at any size, honor reduced motion, and follow the
// theme. Each one echoes the part of the window it explains.
function tourArt(kind) {
  const scenes = {
    stack: '<div class="sheet s1"></div><div class="sheet s2"></div><div class="sheet s3"><i></i><i></i><i class="short"></i></div>',
    addcard: '<div class="list"><div class="li"></div><div class="li"></div><div class="li new"><i></i></div></div>',
    autosave: '<div class="wdoc">W</div><div class="drop-layer"></div><div class="stack-mini"><div></div><div></div></div>',
    threads: '<svg viewBox="0 0 260 110" fill="none"><path class="lane-a" d="M30 55 C75 55 75 26 130 26 C185 26 185 55 230 55"/><path class="lane-b" d="M30 55 C75 55 75 84 130 84 C185 84 185 55 230 55"/><circle class="knot-a" cx="30" cy="55" r="7"/><circle class="knot-b" cx="230" cy="55" r="7"/></svg>',
    calm: '<div class="calmring"></div><div class="verdict yes calm">✓</div>',
  };
  return `<div class="stage">${scenes[kind] || ''}</div>`;
}

// ---- The map tooltip -------------------------------------------------------------
// The map speaks on hover and on keyboard focus without the browser's usual
// delay: one shared tooltip, filled from the dot's accessible label.
const tip = document.createElement('div');
tip.className = 'tipbox';
tip.setAttribute('aria-hidden', 'true');
document.body.appendChild(tip);

function showTip(node) {
  const label = node.getAttribute('aria-label') || '';
  if (!label) return;
  tip.textContent = label;
  const r = node.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(window.innerWidth - 260, r.left + r.width / 2 - 120))}px`;
  tip.style.top = `${Math.max(8, r.top - tip.offsetHeight - 10)}px`;
  tip.classList.add('show');
}

function hideTip() { tip.classList.remove('show'); }

document.addEventListener('mouseover', e => {
  const node = e.target.closest && e.target.closest('.mapnode');
  if (node) showTip(node); else hideTip();
});
document.addEventListener('focusin', e => {
  const node = e.target.closest && e.target.closest('.mapnode');
  if (node) showTip(node); else hideTip();
});
document.addEventListener('scroll', hideTip, true);

// ---- Typing on the page -------------------------------------------------------

// Elements that stand on their own line. A browser builds these when text is
// pasted in, one per paragraph of whatever was copied.
const LINE_OF_ITS_OWN = new Set(['DIV', 'P', 'LI', 'BLOCKQUOTE', 'PRE',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TR', 'SECTION', 'ARTICLE']);

// The text a paragraph holds, with line breaks kept. textContent alone would
// run lines together, so BR elements become newlines. Block elements such as
// the DIVs a browser creates when paragraphs are pasted also start a new
// line; otherwise the last word of one line joins the first word of the next.
// Word by word, what an edit kept, removed, and added, by the longest run of
// words the two share. A paragraph is short, so the full table is cheap; an
// unusually long one is shown as replaced whole rather than worked through.
function wordDiff(a, b) {
  const x = a.split(/(\s+)/).filter(Boolean);
  const y = b.split(/(\s+)/).filter(Boolean);
  if (x.length * y.length > 250000) return [{ op: 'del', text: a }, { op: 'ins', text: b }];
  const dp = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  const push = (op, text) => {
    const last = out[out.length - 1];
    if (last && last.op === op) last.text += text; else out.push({ op, text });
  };
  let i = 0, j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { push('eq', x[i]); i++; j++; }
    else if (j >= y.length || (i < x.length && dp[i + 1][j] >= dp[i][j + 1])) { push('del', x[i]); i++; }
    else { push('ins', y[j]); j++; }
  }
  return out;
}

function markedEdit(before, after) {
  return wordDiff(before || '', after || '').map(s => s.op === 'eq' ? esc(s.text)
    : s.op === 'ins' ? `<ins class="mine" title="Added, not saved yet">${esc(s.text)}</ins>`
      : `<del class="mine" title="Removed, not saved yet">${esc(s.text)}</del>`).join('');
}

// Clicking back into a marked paragraph turns it back into plain text to
// type in, with the caret at its end; leaving it shows the marks again.
document.addEventListener('focusin', e => {
  const para = e.target.closest && e.target.closest('[data-block][data-marked]');
  if (!para) return;
  const text = state.pending.get(Number(para.dataset.block));
  delete para.dataset.marked;
  para.textContent = text ?? '';
  const range = document.createRange();
  range.selectNodeContents(para);
  range.collapse(false);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
});
document.addEventListener('focusout', e => {
  const para = e.target.closest && e.target.closest('[data-block]');
  if (!para || para.dataset.marked || !state.doc) return;
  const index = Number(para.dataset.block);
  const block = state.doc.blocks.find(b => b.index === index);
  const text = state.pending.get(index);
  if (!block || text === undefined) return;
  para.dataset.marked = '1';
  para.innerHTML = markedEdit(block.text, text) || '<br>';
});

function editedText(el) {
  let out = '';
  for (const node of el.childNodes) {
    if (node.nodeType === 3) { out += node.nodeValue; continue; }
    if (node.nodeName === 'BR') { out += '\n'; continue; }
    const inner = editedText(node);
    if (!LINE_OF_ITS_OWN.has(node.nodeName)) { out += inner; continue; }
    if (out && !out.endsWith('\n')) out += '\n';
    out += inner + '\n';
  }
  return out.replace(/\u00a0/g, ' ').replace(/\n$/, '');
}

// How far into a paragraph's text the caret sits, counted the same way the
// text itself is read so the two cannot drift apart. Null when there is no
// caret to speak of.
function caretOffset(para) {
  const selection = window.getSelection();
  if (!selection || !selection.rangeCount) return null;
  const point = selection.getRangeAt(0);
  if (!para.contains(point.endContainer)) return null;
  const upTo = document.createRange();
  upTo.selectNodeContents(para);
  upTo.setEnd(point.endContainer, point.endOffset);
  const holder = document.createElement('div');
  holder.appendChild(upTo.cloneContents());
  return editedText(holder).length;
}

// Writes a run of lines as paragraphs of their own, following the block they
// start from, and leaves the caret at the end of the last one.
async function addParagraphsAfter(index, lines) {
  for (let i = 0; i < lines.length; i++) {
    // Each new paragraph is placed against the file it was seen in, so one
    // that moved underneath the page is caught rather than written blind.
    const r = await docuherence.structureEdit(state.selected, 'insert', index + i, lines[i], state.docFingerprint);
    if (!r || r.stale) {
      await loadDocument({ keepPending: true });
      toast('This document changed on disk, so the page caught up. Look it over and try again.');
      return;
    }
    state.docFingerprint = r.fingerprint;
  }
  await loadDocument();
  focusBlock(index + lines.length, true);
}

// Typing on the page records the paragraph as pending rather than writing at
// once. A version should be a decision, not a side effect of a keystroke.
document.addEventListener('input', e => {
  const para = e.target.closest && e.target.closest('[data-block]');
  if (!para || !state.doc) return;
  const index = Number(para.dataset.block);
  const block = state.doc.blocks.find(b => b.index === index);
  if (!block) return;
  const text = editedText(para);
  if (text === block.text) state.pending.delete(index);
  else state.pending.set(index, text);
  updateCanvasBar();
  // Practice says what to do next as soon as there is something to save.
  const strip = $('#drive');
  if (strip && state.drive && state.drive.stage === 'save') {
    strip.outerHTML = driveStrip();
    setTimeout(placeBeacon, 0);
  }
});

// Splits pasted text into lines, normalizing Windows and old Mac line endings
// so carriage returns do not end up in the saved file.
function pastedLines(raw) {
  return raw.replace(/\r\n?/g, '\n').split('\n');
}

// Paste as plain text. Pasted markup would carry styling that cannot be
// written back into the document. The first line joins the paragraph at the
// caret, and each following line becomes a paragraph of its own.
document.addEventListener('paste', async (e) => {
  const para = e.target.closest && e.target.closest('[data-block]');
  if (!para || !state.doc) return;
  e.preventDefault();
  const raw = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
  if (!raw) return;
  const lines = pastedLines(raw);
  // insertText rather than writing to the element, so the caret lands after
  // what was pasted and the browser keeps its own undo history intact.
  document.execCommand('insertText', false, lines[0]);
  if (lines.length === 1) return;
  const index = Number(para.dataset.block);
  await saveEdits();
  await addParagraphsAfter(index, lines.slice(1));
});

// Return makes a new paragraph, and backspace at the start of an empty one
// removes it, which is what any writer expects a page to do.
// Command or Control with F goes straight to finding a document, as it does
// in most applications, from anywhere in the window.
document.addEventListener('keydown', e => {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'f' || $('#scrim').classList.contains('open')) return;
  e.preventDefault();
  $('#search').focus();
  $('#search').select();
});

document.addEventListener('keydown', async e => {
  const para = e.target.closest && e.target.closest('[data-block]');
  if (!para || !state.doc) return;

  if ((e.metaKey || e.ctrlKey) && e.key === 's') {
    e.preventDefault();
    await saveEdits();
    return;
  }

  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    const index = Number(para.dataset.block);
    // Return splits the paragraph at the caret: the text after the caret moves
    // into a new paragraph below.
    const full = editedText(para);
    const at = caretOffset(para);
    const head = at === null ? full : full.slice(0, at);
    const tail = at === null ? '' : full.slice(at);
    state.pending.set(index, head);
    // Pending text is written first, so the new paragraph lands after what is
    // actually on the page rather than after a stale copy of it.
    await saveEdits();
    await addParagraphsAfter(index, [tail]);
    return;
  }

  if (e.key === 'Backspace' && editedText(para).trim() === '' && state.doc.blocks.length > 1) {
    const index = Number(para.dataset.block);
    const selection = window.getSelection();
    if (selection && selection.anchorOffset === 0) {
      e.preventDefault();
      state.pending.delete(index);
      const r = await docuherence.structureEdit(state.selected, 'remove', index, '', state.docFingerprint);
      if (!r || r.stale) toast('This document changed on disk, so the page caught up. Look it over and try again.');
      await loadDocument();
      focusBlock(Math.max(0, index - 1), true);
    }
  }
});

// Puts the caret in a paragraph after the page has been rebuilt, at the end
// when following a deletion so typing continues where the text left off.
function focusBlock(index, atEnd = false) {
  const el = $(`[data-block="${index}"]`);
  if (!el) return;
  el.focus();
  if (!atEnd) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

// The save and discard controls are the only part of the canvas that changes
// as someone types, so they are updated on their own. Rebuilding the page
// under a live caret would throw the caret to the top of the document.
function updateCanvasBar() {
  const bar = $('.canvas-status');
  if (!bar) return;
  const n = state.pending.size;
  bar.innerHTML = canvasStatus();
  const save = $('#canvas-save');
  const discard = $('#canvas-discard');
  if (save) save.disabled = !n || state.saving;
  if (discard) discard.disabled = !n;
  document.querySelectorAll('[data-block]').forEach(p =>
    p.classList.toggle('edited', state.pending.has(Number(p.dataset.block))));
}

// ---- Messages ---------------------------------------------------------------------
// Short status messages, bottom right, read out politely to screen readers.
// One with a button stays longer, so there is time to press it.
function toast(msg, action = null) {
  const el = document.createElement('div');
  el.className = 'toast';
  const words = document.createElement('span');
  words.textContent = msg;
  el.appendChild(words);
  if (action) {
    const b = document.createElement('button');
    b.className = 'toast-act';
    b.textContent = action.label;
    b.addEventListener('click', () => { el.remove(); action.run(); });
    el.appendChild(b);
  }
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), action ? 10000 : 5000);
}

// Every way out of a document comes through here, so each one asks before
// throwing away typing that was never saved.
function closeDocument() {
  if (walk && !walkBusy) stopWalk();
  if (state.pending.size && !confirm(
    'You have typed on this page without saving. Leave the document and lose that typing?')) return false;
  state.selected = null;
  state.detail = null;
  state.pending = new Map();
  state.who = null;
  state.center = 'page';
  render();
  $('#main').focus();
  return true;
}

async function addDocument() {
  const id = await docuherence.addDocumentDialog();
  if (id) { await refresh(); await select(id); toast('Added. Its first version is kept.'); }
}

function newDocument() {
  promptModal('Start a blank document', 'A blank Word document, kept from its very first save. What should it be called?', 'Document name', async v => {
    const id = await docuherence.createDocument(v);
    await refresh();
    await select(id);
  }, '', 'Create');
}

async function receiveDocument() {
  const r = await docuherence.importBundle();
  if (!r) return;
  await refresh();
  await select(r.docId);
  state.panel = 'people';
  renderMain();
  toast(`Opened “${r.title}” from ${r.from}${r.commitsAdded ? `, with ${plural(r.commitsAdded, 'new version')}` : ''}.`);
}

// ---- Wiring ---------------------------------------------------------------------------

$('#btn-help').innerHTML = icon('help');
$('#homenav-icon').innerHTML = icon('home');
$('#btn-settings').innerHTML = icon('gear');
$('#search-icon').innerHTML = icon('search');
$('#btn-homenav').addEventListener('click', () => { if (state.selected) closeDocument(); });
$('#btn-help').addEventListener('click', helpModal);
$('#btn-settings').addEventListener('click', settingsModal);
$('#btn-sync').addEventListener('click', syncModal);
$('#whoami').addEventListener('click', () => nameModal());
// Finding a document always happens on Home, where the documents are. From an
// open document the search goes there, unless typing on the page is still
// unsaved and the person chooses to stay.
$('#search').addEventListener('input', e => {
  state.query = e.target.value;
  if (state.selected && !closeDocument()) return;
  render();
  $('#search').focus();
});

// Menu bar items do what the matching control in the window does, so there is
// one way each thing happens.
docuherence.onMenu((action) => {
  const act = {
    settings: settingsModal, new: newDocument, add: addDocument, receive: receiveDocument,
    help: helpModal, walkthrough: openTour, license: licenseModal, selfcheck: selfCheckModal,
    testdrive: practiceModal,
  }[action];
  if (act) act();
});

$('#scrim').addEventListener('click', e => {
  if (e.target === e.currentTarget || e.target.closest('[data-close]')) closeModal();
});

document.addEventListener('keydown', e => {
  if (walk) {
    const card = $('#walk .walk-card');
    if (card) trapTab(card, e);
    if (e.key === 'Escape') { e.preventDefault(); stopWalk(); }
    return;
  }
  if ($('#scrim').classList.contains('open')) {
    trapTab($('#modal'), e);
    if (e.key === 'Escape') closeModal();
    return;
  }
  if (e.key !== 'Escape') return;
  // Escape steps back one level: from a comparison or the decisions screen to
  // the page, then from the document to Home.
  if (state.selected && state.center !== 'page') { state.center = 'page'; state.compareResult = null; renderMain(); return; }
  if (state.compareMode) { state.compareMode = false; state.compareSel = []; renderMain(); return; }
  if (state.selected && !e.target.closest?.('[data-block]')) closeDocument();
});

// Every control inside the main area is handled by one listener, which keeps
// working however often the area is rebuilt.
$('#main').addEventListener('click', async e => {
  const t = e.target;

  // ---- Home
  if (t.closest('#start-add')) { addDocument(); return; }
  if (t.closest('#start-new')) { newDocument(); return; }
  if (t.closest('#start-receive')) { receiveDocument(); return; }
  if (t.closest('#start-sample')) { practiceModal(); return; }
  if (t.closest('#home-together')) { syncModal(); return; }
  if (t.closest('#open-removed')) { removedModal(); return; }
  if (t.closest('#open-check')) { selfCheckModal(); return; }
  if (t.closest('#clear-search')) { state.query = ''; $('#search').value = ''; render(); $('#search').focus(); return; }
  const sort = t.closest('[data-sort]');
  if (sort) { state.homeSort = sort.dataset.sort; renderMain(); return; }
  if (t.closest('#toggle-archived')) { state.showArchived = !state.showArchived; render(); return; }
  const card = t.closest('.docrow[data-doc], .resume[data-doc]');
  if (card) { select(card.dataset.doc); return; }

  const det = state.detail;
  if (!det) return;
  if (await driveClick(t, det)) return;

  // ---- The next step line, and the same actions from the People tab
  const next = t.closest('[data-next]');
  if (next) {
    const what = next.dataset.next;
    if (what === 'name') nameModal();
    else if (what === 'settle') openSettle();
    else if (what === 'combine') combine(next.dataset.branch);
    else if (what === 'look') {
      const fromId = det.branches[det.head];
      const toId = det.branches[next.dataset.branch];
      const result = await docuherence.compare(state.selected, fromId, toId);
      state.compareResult = { pair: [fromId, toId], result };
      state.center = 'compare';
      renderMain();
    } else if (what === 'whatsnew') {
      const fresh = arrivedSince(det);
      if (!fresh) return;
      const headId = det.branches[det.head];
      // Each version is compared with the one before it, so every change is
      // shown under its author. Past eight versions a single comparison of the
      // whole span reads better than a long run of small ones.
      const steps = [];
      let from = fresh.fromId;
      if (fresh.chain.length <= 8) {
        for (const c of fresh.chain) {
          steps.push({ commit: c, from, result: await docuherence.compare(state.selected, from, c.id) });
          from = c.id;
        }
      }
      state.compareResult = steps.length
        ? { pair: [fresh.fromId, headId], steps }
        : { pair: [fresh.fromId, headId], result: await docuherence.compare(state.selected, fresh.fromId, headId) };
      state.center = 'compare';
      // Seen once it has been shown, not before.
      await markSeen(det);
      renderMain();
    }
    return;
  }

  // ---- The header
  if (t.closest('#a-open')) {
    // Typing on the page exists only in this window. It is written into the
    // file, without keeping a version, before the editor opens it, so the
    // editor shows what is on screen.
    const carried = state.pending.size;
    if (carried && !(await handOverEdits())) return;
    await docuherence.openDocument(state.selected, det.head);
    toast(carried
      ? `Your typing went across to ${editorName()}. Save there to keep it as a version.`
      : `Opened in ${editorName()}. Every save there is kept as a version.`);
    return;
  }
  if (t.closest('#a-open-with')) { editorChooserModal(); return; }
  if (t.closest('#a-share')) {
    const p = await docuherence.exportBundle(state.selected, det.meta.title);
    if (p) { toast(forThisMachine('Saved as one file. Send it by AirDrop, email, or any way you like.')); docuherence.reveal(p); }
    return;
  }
  if (t.closest('#a-more')) { moreModal(det); return; }
  if (t.closest('#branch-pill')) { branchSwitchModal(det); return; }

  // ---- The page
  if (t.closest('#canvas-save')) { await saveEdits(); return; }
  if (t.closest('#canvas-discard')) {
    state.pending = new Map();
    renderMain();
    toast('Your typing was undone. The page shows what was last saved.');
    return;
  }
  if (t.closest('#who-toggle')) {
    if (state.who) { state.who = null; renderMain(); return; }
    state.who = await docuherence.whoWrote(state.selected).catch(() => null);
    if (!state.who) toast('Who wrote each paragraph could not be worked out for this document.');
    renderMain();
    if (state.who && state.drive && state.drive.docId === state.selected && state.drive.stage === 'who') {
      state.drive = await docuherence.driveEvent('who');
      renderMain();
    }
    return;
  }
  const mark = t.closest('[data-who-commit]');
  if (mark) {
    state.panel = 'history';
    state.expandedId = mark.dataset.whoCommit;
    renderMain();
    [...document.querySelectorAll('.layer-head')].find(x => x.dataset.commit === mark.dataset.whoCommit)?.scrollIntoView?.({ block: 'center' });
    return;
  }

  // ---- What changed
  if (t.closest('#close-compare') || t.closest('#close-settle')) {
    state.center = 'page';
    state.compareResult = null;
    renderMain();
    return;
  }
  if (t.closest('#toggle-same')) {
    state.compareResult.onlyChanges = state.compareResult.onlyChanges === false;
    renderMain();
    return;
  }
  if (t.closest('#change-report')) {
    const [oldId, newId] = state.compareResult.pair;
    const r = await docuherence.changeReport(state.selected, oldId, newId, det.meta.title);
    if (r && r.same) toast('These two versions read the same, so there is nothing to mark.');
    else if (r && r.path) { toast('Saved. Anyone can open it in Word and see each change marked.'); docuherence.reveal(r.path); }
    return;
  }
  const bring = t.closest('[data-bring-type]');
  if (bring) {
    const oldId = bring.dataset.bringFrom || state.compareResult.pair[0];
    const row = { type: bring.dataset.bringType, a: Number(bring.dataset.bringA) };
    if (bring.dataset.bringB !== '') row.b = Number(bring.dataset.bringB);
    try {
      const c = await docuherence.bringBack(state.selected, oldId, row);
      await select(state.selected, { keepPending: true });
      const headId = state.detail.branches[state.detail.head];
      state.compareResult = { pair: [oldId, headId], result: await docuherence.compare(state.selected, oldId, headId) };
      state.center = 'compare';
      renderMain();
      toast(`Brought back and kept as ${prettyLabel(c)}.`);
    } catch {
      toast('That paragraph could not be brought back from here. Try Go back to this version in History instead.');
    }
    return;
  }

  // ---- Deciding on changes
  const decide = t.closest('[data-decide]');
  if (decide) {
    const id = decide.dataset.group;
    if (state.decisions[id] === decide.dataset.decide) delete state.decisions[id];
    else state.decisions[id] = decide.dataset.decide;
    renderMain();
    return;
  }
  if (t.closest('#settle-all-accept') || t.closest('#settle-all-reject')) {
    const choice = t.closest('#settle-all-accept') ? 'accept' : 'reject';
    for (const g of state.changes) if (g.settleable) state.decisions[g.id] = choice;
    renderMain();
    return;
  }
  if (t.closest('#settle-save')) {
    const n = Object.keys(state.decisions).length;
    const c = await docuherence.settle(state.selected, state.decisions);
    state.decisions = {};
    await select(state.selected);
    await loadChanges();
    state.center = state.changes.length ? 'settle' : 'page';
    renderMain();
    toast(c ? `Saved ${plural(n, 'decision')} as ${prettyLabel(c)}.` : 'Nothing was changed.');
    return;
  }

  // ---- The panel
  const tab = t.closest('[data-panel]');
  if (tab) { state.panel = tab.dataset.panel; renderMain(); return; }
  if (t.closest('#a-compare')) {
    state.compareMode = !state.compareMode;
    state.compareSel = [];
    renderMain();
    return;
  }
  const tv = t.closest('[data-tv]');
  if (tv) {
    state.settings = await docuherence.setSettings({ ...state.settings, historyView: tv.dataset.tv });
    renderMain();
    return;
  }
  if (t.closest('#run-compare')) {
    const byId = Object.fromEntries(det.commits.map(c => [c.id, c]));
    const [x, y] = state.compareSel;
    // A version can leave the list underneath the button when work arrives,
    // and reading the time of one that is gone would stop the page.
    if (!byId[x] || !byId[y]) {
      state.compareSel = [];
      renderMain();
      toast('One of those versions is no longer in the list. Choose two again.');
      return;
    }
    const pair = byId[x].ts <= byId[y].ts ? [x, y] : [y, x];
    state.compareResult = { pair, result: await docuherence.compare(state.selected, pair[0], pair[1]) };
    state.compareMode = false;
    state.compareSel = [];
    state.center = 'compare';
    renderMain();
    return;
  }
  const act = t.closest('[data-act]');
  if (act) { await versionAction(act, det); return; }
  const node = t.closest('.mapnode, .layer-head');
  if (node) {
    const id = node.dataset.commit;
    if (state.compareMode) {
      if (state.compareSel.includes(id)) state.compareSel = state.compareSel.filter(x => x !== id);
      else if (state.compareSel.length < 2) state.compareSel.push(id);
    } else {
      state.expandedId = state.expandedId === id ? null : id;
    }
    renderMain();
    return;
  }
  if (t.closest('#task-add')) {
    const text = $('#task-text').value.trim();
    if (!text) return;
    await docuherence.addTask(state.selected, { text, assignee: $('#task-who').value.trim() });
    await select(state.selected, { keepPending: true });
    return;
  }
  if (t.closest('#comment-add')) {
    const text = $('#comment-text').value.trim();
    if (!text) return;
    await docuherence.addComment(state.selected, { text });
    await select(state.selected, { keepPending: true });
  }
});

async function versionAction(act, det) {
  const commitId = act.dataset.commit;
  const byId = Object.fromEntries(det.commits.map(x => [x.id, x]));
  const what = act.dataset.act;
  if (what === 'name') {
    promptModal('Name this version', 'A short name that makes it easy to find again, such as Board draft or Sent to the printer.', 'Name', async v => {
      await docuherence.nameVersion(state.selected, commitId, v);
      await select(state.selected, { keepPending: true });
    }, byId[commitId]?.name || '');
  } else if (what === 'note') {
    promptModal('What changed in this version?', 'A short note everyone will see beside it, such as Updated the prices.', 'Note', async v => {
      await docuherence.describeVersion(state.selected, commitId, v);
      await select(state.selected, { keepPending: true });
    });
  } else if (what === 'copy') {
    const p = await docuherence.exportVersion(state.selected, commitId, act.dataset.label, det.meta.title);
    if (p) toast('Saved as a Word file.');
  } else if (what === 'publish') {
    const c = await docuherence.publish(state.selected);
    toast(`Marked as ${prettyLabel(c)}. It carries a gold diamond in the history.`);
    await select(state.selected, { keepPending: true });
  } else if (what === 'compare-prev' || what === 'compare-now') {
    const older = what === 'compare-prev' ? (byId[commitId].parents || [])[0] : commitId;
    const newer = what === 'compare-prev' ? commitId : det.branches[det.head];
    state.compareResult = { pair: [older, newer], result: await docuherence.compare(state.selected, older, newer) };
    state.center = 'compare';
    renderMain();
  } else if (what === 'view-copy') {
    await docuherence.checkout(state.selected, act.dataset.branch);
    await select(state.selected);
    toast(`Now showing ${displayBranch(act.dataset.branch, state.settings.author)}`);
  } else if (what === 'combine-copy') {
    await combine(act.dataset.branch);
  } else if (what === 'returned') {
    const r = await docuherence.importReturned(state.selected, commitId);
    if (r) {
      await select(state.selected);
      state.panel = 'people';
      renderMain();
      toast(`Their copy arrived as ${displayBranch(r.branch, state.settings.author)}. Look at it or combine it in.`);
    }
  } else if (what === 'revert') {
    await docuherence.revert(state.selected, commitId);
    toast('Done. That version is back on the page as the newest one, and every other version is still kept.');
    await select(state.selected);
  }
}

$('#main').addEventListener('change', async e => {
  const box = e.target.closest('[data-task]');
  if (box) {
    await docuherence.setTaskDone(state.selected, box.dataset.task, box.checked);
    await select(state.selected, { keepPending: true });
  }
});

// Dots on the map are drawn shapes rather than buttons, so Enter and Space
// are given to them by hand.
$('#main').addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('.mapnode')) {
    e.preventDefault();
    e.target.closest('.mapnode').dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }
});

// ---- News from the machine ------------------------------------------------------------
// The main process announces saves from the editor and work arriving; the
// window refreshes itself rather than trusting any details in the message.
docuherence.onChange(() => refresh());
docuherence.onVersionRecorded(async p => {
  if (p.parallelBranch) {
    toast('Someone else’s work arrived while you were editing, so your save was kept safely as a copy of its own. Combine it in whenever you are ready.');
  } else {
    toast(`${prettyLabel({ label: p.label })} kept from ${editorName()}`, {
      label: 'Add a note',
      run: () => promptModal('What changed in this version?', 'A short note everyone will see beside it, such as Updated the prices.', 'Note', async v => {
        await docuherence.describeVersion(p.docId, p.commitId, v);
        if (p.docId === state.selected) await select(state.selected, { keepPending: true }); else refresh();
      }),
    });
  }
  // A version kept while someone is typing must not empty the page under
  // them or move them off what they were reading.
  if (p.docId === state.selected) await select(state.selected, { keepPending: true });
  else refresh();
});
// The test drive moves on by itself as Jerry works, so the strip is redrawn
// in place, and a word from Jerry reaches the person even when the practice
// document is not the one open.
// Keeps the newest picture of the practice, and when a step has just been
// finished, says so for a few seconds, so progress is felt as well as seen.
let justTimer = null;
function noteDrive(d) {
  const before = state.drive;
  state.drive = d;
  const was = before && DRIVE_STEPS[before.stage];
  const now = d && DRIVE_STEPS[d.stage];
  const finished = before && d && before.docId === d.docId && was
    && (d.stage === 'done' || (now && now.n > was.n));
  if (!finished) return;
  state.driveJust = was.title;
  clearTimeout(justTimer);
  justTimer = setTimeout(() => {
    state.driveJust = null;
    const strip = $('#drive');
    if (strip) strip.outerHTML = driveStrip();
  }, 7000);
}

docuherence.onDrive(d => {
  const before = state.drive;
  noteDrive(d);
  const strip = $('#drive');
  if (d && state.selected === d.docId) {
    if (strip) { strip.outerHTML = driveStrip(); setTimeout(placeBeacon, 0); } else if (state.detail) { renderMain(); }
  } else if (strip) {
    strip.remove();
  }
  if (d && before && d.says !== before.says && state.selected !== d.docId) {
    toast(`${d.friend.split(' ')[0]} says: ${d.says}`, { label: 'Open the plan', run: () => select(d.docId) });
  }
});

// Files dragged onto the window are brought in by the main process, which
// reads them from the drop itself; the page only hears how it went.
let dragDepth = 0;
window.addEventListener('dragenter', e => {
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  dragDepth++;
  document.body.dataset.dropping = 'true';
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) delete document.body.dataset.dropping;
});
window.addEventListener('drop', () => { dragDepth = 0; delete document.body.dataset.dropping; });
docuherence.onDropped(async r => {
  if (r.added.length) {
    await refresh();
    await select(r.added[r.added.length - 1].docId);
    toast(r.added.length === 1 ? `Brought in “${r.added[0].title}”. The file you dropped is never changed.` : `Brought in ${r.added.length} documents.`);
  }
  if (r.refused.length) {
    toast(`Only Word files (.docx) and Docuherence files (.docu) can be brought in. Left out: ${r.refused.join(', ')}${r.more ? ` and ${r.more} more` : ''}.`);
  }
});

docuherence.onBundlesArrived(async arrived => {
  for (const b of arrived) toast(`New work on “${b.title}” arrived from ${b.from}`);
  refresh();
});

// The welcome greets a person exactly once, on their first run.
refresh().then(() => {
  if (state.settings && !state.settings.tourSeen) openTour();
});
