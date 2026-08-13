// app.js
// Renderer logic. One small state object, pure render functions, and event
// wiring at the bottom. Every capability call goes through window.docuherence,
// the narrow bridge defined in preload.js.

/* global docuherence */

const state = {
  documents: [],
  config: {},
  settings: { theme: 'system', colorVision: 'default', author: '' },
  selected: null,        // docId
  detail: null,          // result of docuherence.versions(selected)
  tab: 'history',
  compareMode: false,
  compareSel: [],        // up to two commit ids, oldest first by click order
  compareResult: null,
  query: '',
  expandedId: null,      // version row opened for its actions
  timelineView: 'map',   // 'map' braid or 'list' cards
  copyFilter: 'all',     // which copy the feed shows
};

const $ = (sel) => document.querySelector(sel);
// Every string that reaches innerHTML passes through esc first. Document
// titles, task text, and comments are typed by people (including other
// people, via bundles) and are treated as hostile by default.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));


// A small stroke icon set rendered inline, so buttons carry a picture as well
// as a word. One consistent weight, sized to sit beside 13px text.
const ICONS = {
  add: '<path d="M12 5v14M5 12h14"/>',
  doc: '<path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7z"/><path d="M14 3v4h4"/>',
  inbox: '<path d="M3 13h5l2 3h4l2-3h5"/><path d="M5 6h14l2 7v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z"/>',
  sample: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5 14 8l-1.5 4.5L8 16z"/>',
  open: '<path d="M7 17 17 7"/><path d="M9 7h8v8"/>',
  compare: '<rect x="3" y="5" width="7" height="14" rx="1.5"/><rect x="14" y="5" width="7" height="14" rx="1.5"/>',
  share: '<path d="M12 15V4"/><path d="m8 8 4-4 4 4"/><path d="M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6"/>',
  branch: '<circle cx="7" cy="6" r="2.4"/><circle cx="7" cy="18" r="2.4"/><circle cx="17" cy="9" r="2.4"/><path d="M7 8.4v7.2M17 11.4c0 3-4 3.4-7 4"/>',
  merge: '<circle cx="7" cy="6" r="2.4"/><circle cx="7" cy="18" r="2.4"/><circle cx="17" cy="12" r="2.4"/><path d="M7 8.4c0 4.5 5 3.6 7.6 3.6M7 15.6V8.4"/>',
  flag: '<path d="M6 21V4"/><path d="M6 5h11l-2.5 3.5L17 12H6"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.8 2.1c-.8.5-1.3 1-1.3 1.9"/><circle cx="12" cy="16.6" r=".5"/>',
  import: '<path d="M12 4v11"/><path d="m8 11 4 4 4-4"/><path d="M5 19h14"/>',
};

function icon(name) {
  return `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

// Thread palettes per color vision mode. The default set is Okabe and Ito;
// deutan and protan vision lean on the blue to orange axis; tritan vision
// avoids blue against green and leans on red against green; monochromacy
// separates by lightness alone. Switching modes therefore recolors the
// whole timeline and every author mark, not just the comparison view.
const LANE_SETS = {
  default: ['#0072b2', '#e69f00', '#009e73', '#cc79a7', '#56b4e9', '#d55e00', '#8a7500'],
  deuteranopia: ['#0072b2', '#e69f00', '#56b4e9', '#9a6a00', '#003d61', '#f2c14e', '#6d5200'],
  protanopia: ['#0072b2', '#e69f00', '#56b4e9', '#9a6a00', '#003d61', '#f2c14e', '#6d5200'],
  tritanopia: ['#c23b22', '#1d8348', '#7b241c', '#52be80', '#943126', '#145a32', '#e59866'],
  monochromacy: ['#5c5c5c', '#a8a8a8', '#7f7f7f', '#c9c9c9', '#404040', '#919191', '#6d6d6d'],
};


// The primary button carries the name of the editor the person actually
// uses; with no choice made it stays the familiar "Word".
function editorName() {
  const id = state.settings.editor;
  const found = (state.editors || []).find(e => e.id === id);
  return found ? found.name.replace('Microsoft ', '') : 'Word';
}

// The engine speaks in branches and semantic labels; people see plainer
// words. Versions count up as Version 1, 2, 3; published versions become
// Milestones; branches present as copies with their owner's name. All of
// the machinery stays under the hood, exactly where it belongs.
function prettyLabel(c) {
  if (!c) return '';
  const major = /^v(\d+)\.0$/.exec(c.label);
  if (c.published || major) return `Milestone ${major ? major[1] : ''}`.trim();
  const n = /^v0\.0\.(\d+)$/.exec(c.label);
  return n ? `Version ${n[1]}` : c.label;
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
  if (name.includes('/')) {
    const owner = name.slice(0, name.indexOf('/'));
    return `${titleCase(owner)}'s copy`;
  }
  if (name.startsWith('review-')) return `Review copy: ${titleCase(name.slice(7).replace(/-\d+$/, ''))}`;
  const selfSlug = (selfAuthor || '').toLowerCase().replace(/[^\w-]+/g, '-');
  if (/-parallel(-\d+)?$/.test(name)) {
    const owner = name.replace(/-parallel(-\d+)?$/, '');
    return owner === selfSlug ? 'Your side copy' : `${titleCase(owner)}'s side copy`;
  }
  return titleCase(name);
}

// One color per person, everywhere, forever. The color comes from a stable
// hash of the name, so the same collaborator wears the same color across
// documents, sessions, and machines with no registry to sync, and the
// palette follows the active color vision mode. Streams keep their own
// colors for copies; dots and author marks answer the question of who.
function authorColor(name) {
  const palette = LANE_SETS[document.documentElement.dataset.cv] || LANE_SETS.default;
  const s = String(name || '?').toLowerCase().trim();
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (((h << 5) + h) + s.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

// Two letter initials for the little author marks beside versions and
// comments; their color is the person's own, from authorColor.
function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  return ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase();
}

// Branch colors are assigned by sorted name so the same copy keeps the
// same color across sessions and across every collaborator's machine, and
// the palette follows the active color vision mode.
function laneFor(branch, branches) {
  const palette = LANE_SETS[document.documentElement.dataset.cv] || LANE_SETS.default;
  const names = Object.keys(branches || {}).sort();
  return palette[Math.max(0, names.indexOf(branch)) % palette.length];
}

// Times read as people speak: just now, minutes, hours, days, then a
// plain date once the difference stops being conversational.
function relTime(ts) {
  const d = Date.now() - ts;
  const min = Math.round(d / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} hr ago`;
  const days = Math.round(h / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return new Date(ts).toLocaleDateString();
}

// ---- Theme -----------------------------------------------------------------

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

// Theme resolution happens here and nowhere else. System mode reads the
// media query live, so switching the Mac appearance restyles the app
// without a relaunch.
function applyTheme() {
  const mode = state.settings.theme === 'system'
    ? (darkQuery.matches ? 'dark' : 'light')
    : state.settings.theme;
  document.documentElement.dataset.theme = mode;
  document.documentElement.dataset.cv = state.settings.colorVision || 'default';
}
darkQuery.addEventListener('change', applyTheme);

// ---- Data ---------------------------------------------------------------

// Full re-pull of application state. Called on boot and on every push
// event from the main process; the render below is cheap enough that no
// finer grained invalidation is worth its complexity.
async function refresh() {
  const s = await docuherence.state();
  state.documents = s.documents;
  state.config = s.config;
  state.settings = s.settings;
  state.watching = s.watching || [];
  state.activity = s.activity || [];
  if (!state.editors) state.editors = await docuherence.listEditors().catch(() => []);
  if (state.selected && !state.documents.find(d => d.id === state.selected)) {
    state.selected = null;
    state.detail = null;
  }
  if (state.selected) state.detail = await docuherence.versions(state.selected);
  applyTheme();
  render();
}

async function select(docId) {
  state.selected = docId;
  state.tab = 'history';
  state.compareMode = false;
  state.compareSel = [];
  state.compareResult = null;
  state.expandedId = null;
  state.copyFilter = 'all';
  state.detail = await docuherence.versions(docId);
  render();
}

// ---- Rendering ------------------------------------------------------------

function render() {
  renderSidebar();
  renderMain();
}

// The library: documents grouped by collection, archived ones gathered
// at the bottom, filtered by the live search field.
function renderSidebar() {
  const list = $('#doclist');
  const q = state.query.toLowerCase();
  const docs = state.documents.filter(d => !q || d.title.toLowerCase().includes(q));
  const groups = new Map();
  for (const d of docs.filter(d => !d.archived)) {
    const key = d.collection || 'Documents';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(d);
  }
  const archived = docs.filter(d => d.archived);
  let html = '';
  for (const [name, items] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    html += `<div class="group-label">${esc(name)}</div>`;
    for (const d of items) html += docItem(d);
  }
  if (archived.length) {
    html += `<div class="group-label">Archived</div>`;
    for (const d of archived) html += docItem(d);
  }
  if (!docs.length) {
    html = `<div class="group-label" style="padding-top:20px;">No documents yet</div>`;
  }
  list.innerHTML = html;

  const sync = $('#sync-status');
  if (state.config.syncFolder) {
    sync.innerHTML = `<span class="sync-dot on"></span>Auto sharing on`;
    sync.title = `Copies travel by themselves through ${state.config.syncFolder}. Click to learn more or change it.`;
  } else {
    sync.innerHTML = `<span class="sync-dot"></span>Auto sharing off`;
    sync.title = 'Click to learn what auto sharing is and turn it on';
  }
}

// One sidebar row: title on top, latest version label and age beneath,
// with the whole row as a single 44 px button.
function docItem(d) {
  const active = d.id === state.selected ? ' active' : '';
  const latest = d.latest
    ? `<span class="vlabel">${esc(d.latest.name || prettyLabel(d.latest))}</span><span>·</span><span>${relTime(d.latest.ts)}</span>`
    : '';
  const busy = (state.activity || []).some(p => p.docId === d.id);
  return `<button class="docitem${active}" data-doc="${d.id}">
    <span class="t">${esc(d.title)}${busy ? ' <span class="pulse" title="A collaborator is editing right now"></span>' : ''}</span>
    <span class="m">${latest}</span>
  </button>`;
}

// The document view: serif title, branch pill, action row, tabs, and the
// active pane. Buttons that cannot act yet are disabled with a reason in
// the tooltip rather than hidden, so the capability stays discoverable.
function renderMain() {
  const main = $('#main');
  if (!state.selected || !state.detail) {
    main.innerHTML = emptyState();
    return;
  }
  const doc = state.documents.find(d => d.id === state.selected);
  const det = state.detail;
  const extras = det.extras || { tasks: [], discussions: [] };
  const openTasks = extras.tasks.filter(t => !t.done).length;

  main.innerHTML = `
    <header class="dochead">
      <h1>${esc(det.meta.title)}${(state.watching || []).includes(state.selected) ? ' <span class="badge live">Open for editing</span>' : ''}</h1>
      <div class="sub">
        <button class="branch-pill" id="branch-pill" title="See or switch between copies of this document">
          <span class="lane" style="background:${laneFor(det.head, det.branches)}"></span>
          Viewing: ${esc(displayBranch(det.head, state.settings.author))}
        </button>
        <span>${det.commits.length} version${det.commits.length === 1 ? '' : 's'}</span>
        ${(state.activity || []).filter(p => p.docId === state.selected).map(p =>
          `<span class="livechip"><span class="pulse"></span><span class="avatar small" style="--lane:${authorColor(p.author)}">${esc(initials(p.author))}</span>${esc(p.author)} is editing now</span>`).join('')}
      </div>
    </header>
    <div class="actionbar">
      <div class="split">
        <button class="btn primary" id="a-open">${icon('open')}${state.settings.editor ? `Open in ${esc(editorName())}` : 'Open to edit'}</button>
        <button class="btn primary split-tail" id="a-open-with" aria-label="Choose which app opens documents" title="Choose which app opens documents">▾</button>
      </div>
      <button class="btn" id="a-compare" aria-pressed="${state.compareMode}">${icon('compare')}${state.compareMode ? 'Cancel compare' : 'Compare'}</button>
      <button class="btn" id="a-share" title="Save this document with its whole history as one file to send">${icon('share')}Share</button>
      <span class="spacer"></span>
      ${Object.keys(det.branches).length > 1 ? `<button class="btn" id="a-merge" title="Fold another copy's work into this one">${icon('merge')}Combine</button>` : ''}
      <button class="btn quiet iconbtn" id="a-more" aria-label="More actions" title="Start a copy, import a version, rename, and more">${icon('more')}</button>
    </div>
    <div class="tabs" role="tablist">
      <button class="tab ${state.tab === 'history' ? 'active' : ''}" data-tab="history" role="tab">Versions</button>
      <button class="tab ${state.tab === 'tasks' ? 'active' : ''}" data-tab="tasks" role="tab">Tasks${openTasks ? `<span class="count">${openTasks}</span>` : ''}</button>
      <button class="tab ${state.tab === 'discussion' ? 'active' : ''}" data-tab="discussion" role="tab">Discussion${extras.discussions.length ? `<span class="count">${extras.discussions.length}</span>` : ''}</button>
    </div>
    <div class="pane" id="pane">${renderPane(det, extras)}</div>
  `;
}

// First run teaching happens in the empty state itself: three numbered
// steps that mirror the three sidebar actions, so the screen that shows
// when nothing exists is the screen that explains what to do.
function emptyState() {
  return `<div class="empty">
    <div class="hero" aria-hidden="true">
      <div class="sheet s1"></div><div class="sheet s2"></div><div class="sheet s3">
        <i></i><i></i><i></i><i class="short"></i>
      </div>
    </div>
    <h2>Every version of your document, kept</h2>
    <p>Docuherence records a version each time you save your document.<br/>Nothing leaves this Mac unless you send it yourself.</p>
    <div class="steps">
      <div class="step"><span class="step-glyph">1</span><span><b>Add a document</b>, or start a new one, from the buttons on the left.</span></div>
      <div class="step"><span class="step-glyph">2</span><span><b>Write as usual.</b> Every save becomes a version you can name, compare, or bring back.</span></div>
      <div class="step"><span class="step-glyph">3</span><span><b>Work with others when you want to.</b> Share the document as one file, and their changes come back side by side with yours.</span></div>
    </div>
    <div class="empty-actions">
      <button class="btn primary" id="btn-track-empty">${icon('add')}Add a document</button>
      <button class="btn" id="btn-demo">${icon('sample')}Explore a sample document</button>
    </div>
    <button class="btn quiet small" id="btn-tour">Watch the walkthrough again</button>
  </div>`;
}

function renderPane(det, extras) {
  if (state.tab === 'tasks') return renderTasks(extras);
  if (state.tab === 'discussion') return renderDiscussion(det, extras);
  if (state.compareResult) return renderCompare(det);
  return renderHistory(det);
}

// The strata timeline. In compare mode each layer becomes selectable and
// a hint bar tracks how many of the two picks remain.
// Turns a timestamp into the day header people actually think in: Today,
// Yesterday, then a plain date.
function dayLabel(ts) {
  const d = new Date(ts); const now = new Date();
  const strip = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((strip(now) - strip(d)) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
}

// One feed for the whole document. Every copy's versions interleave in time
// order under day headers, each row carrying its author's mark and its
// copy's thread color, so a collaborator's work is visible the moment the
// document opens, without hunting through streams. Clicking a row opens its
// actions in place; nothing hides behind hover. This follows what version
// interfaces for non specialists have converged on (time ordered, person
// coded, progressively disclosed) rather than the engineer's graph.
function renderHistory(det) {
  const author = state.settings.author;
  const branches = Object.keys(det.branches).sort();
  const headId = det.branches[det.head];
  let html = '';

  const view = state.compareMode ? 'list' : state.timelineView;
  if (state.compareMode) {
    const n = state.compareSel.length;
    html += `<div class="compare-hint">${n === 0 ? 'Pick two versions to compare.' : n === 1 ? 'Pick one more version.' : ''}
      ${n === 2 ? '<button class="btn small primary" id="run-compare">Compare selected</button>' : ''}
    </div>`;
  } else {
    html += `<div class="viewtoggle" role="tablist" aria-label="How to show the versions">
      <button class="vt ${view === 'map' ? 'on' : ''}" data-tv="map">${icon('branch')}Map</button>
      <button class="vt ${view === 'list' ? 'on' : ''}" data-tv="list">${icon('doc')}List</button>
    </div>`;
  }

  // Copy chips: a filter and a map of who is working, in one quiet row.
  if (branches.length > 1) {
    html += `<div class="chips" role="tablist" aria-label="Copies of this document">
      <button class="chip-btn ${state.copyFilter === 'all' ? 'on' : ''}" data-copy="all">All copies</button>
      ${branches.map(b => `
        <button class="chip-btn ${state.copyFilter === b ? 'on' : ''}" data-copy="${esc(b)}">
          <span class="lane" style="background:${laneFor(b, det.branches)}"></span>${esc(displayBranch(b, author))}${b === det.head ? ' <span class="chip-note">viewing</span>' : ''}
        </button>`).join('')}
    </div>`;
  }

  if (view === 'map') {
    html += renderMap(det);
    return html;
  }

  // The feed: newest first, grouped by day. Milestones become gold divider
  // cards of their own.
  const shown = [...det.commits]
    .filter(c => state.copyFilter === 'all' || c.branch === state.copyFilter)
    .sort((x, y) => y.ts - x.ts);
  let lastDay = null;
  html += `<div class="strata" role="list">`;
  for (const c of shown) {
    const day = dayLabel(c.ts);
    if (day !== lastDay) { html += `<div class="dayhead">${esc(day)}</div>`; lastDay = day; }
    const lane = laneFor(c.branch || det.head, det.branches);
    const foreign = (c.branch || det.head) !== det.head;
    const expanded = state.expandedId === c.id && !state.compareMode;
    const sel = state.compareSel.includes(c.id) ? ' selected' : '';
    const selMode = state.compareMode ? ' selectable' : '';
    html += versionCard(c, det, { expanded, selMode, sel });
  }
  html += `</div>`;
  return html;
}


// One version as a card. The list is made of these, and the map shows one
// beneath itself for whichever dot is chosen, so both views speak with a
// single voice.
function versionCard(c, det, { expanded = false, selMode = '', sel = '' } = {}) {
  const author = state.settings.author;
  const headId = det.branches[det.head];
  const lane = laneFor(c.branch || det.head, det.branches);
  const foreign = (c.branch || det.head) !== det.head;
  return `<div class="layer${c.published ? ' published' : ''}${foreign ? ' foreign' : ''}${expanded ? ' expanded' : ''}${selMode}${sel}" role="listitem" data-commit="${c.id}" tabindex="0">
    <div class="thread" style="--lane:${lane}"><span class="rail"></span><span class="knot"></span></div>
    <div class="layer-main">
      <div class="head">
        <span class="avatar" style="--lane:${authorColor(c.author)}">${esc(initials(c.author))}</span>
        <span class="vlabel">${esc(prettyLabel(c))}</span>
        ${c.name ? `<span class="vname">${esc(c.name)}</span>` : ''}
        ${c.id === headId ? '<span class="badge">Current</span>' : ''}
        ${(c.parents || []).length > 1 ? '<span class="badge">Combined</span>' : ''}
        ${foreign ? `<span class="copychip"><span class="lane" style="background:${lane}"></span>${esc(displayBranch(c.branch, author))}</span>` : ''}
        <span class="when">${relTime(c.ts)}</span>
      </div>
      ${c.message ? `<div class="msg">${esc(c.message)}</div>` : ''}
      ${expanded ? layerActions(c, det, foreign) : ''}
    </div>
  </div>`;
}

// The braid: the document's whole life as streams. Time flows left to
// right; each copy is a colored stream with its owner's name; versions are
// dots; a combine is two streams meeting; milestones are gold. Storyline
// layouts of this kind are what narrative visualization research reaches
// for when ordinary people must read parallel activity at a glance, and
// every dot here is a button: choose one and its card opens beneath the
// map with all of its actions.
function renderMap(det) {
  const author = state.settings.author;
  const commits = [...det.commits].sort((x, y) => x.ts - y.ts);
  const lanes = [det.head, ...Object.keys(det.branches).filter(b => b !== det.head).sort()];
  const laneY = (b) => 34 + Math.max(0, lanes.indexOf(b)) * 40;
  const X0 = 150;
  const step = 74;
  const width = X0 + Math.max(1, commits.length - 1) * step + 60;
  const height = 34 + lanes.length * 40 + 26;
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
      const col = laneFor(p.branch || det.head, det.branches);
      edges += `<path d="M ${px} ${py} C ${mx} ${py}, ${mx} ${cy}, ${cx} ${cy}" stroke="${col}" stroke-width="3" fill="none" opacity="0.55"/>`;
    }
    const col = authorColor(c.author);
    const ring = laneFor(c.branch || det.head, det.branches);
    const on = state.expandedId === c.id;
    const combinedFrom = (c.parents || []).length > 1
      ? (c.parents || []).map(pid => byId[pid]).filter(Boolean)
          .map(p => p.author).filter(x => x !== c.author)
      : [];
    const label = `${prettyLabel(c)}${c.name ? ', ' + c.name : ''} by ${c.author}`
      + (combinedFrom.length ? `; combined with work from ${[...new Set(combinedFrom)].join(', ')}` : '')
      + (c.message && !c.name ? `. ${c.message}` : '');
    // Shapes carry their own coordinates: a polygon diamond for milestones
    // and a circle otherwise, so no group positioning is needed.
    const d = 9;
    const shape = c.published
      ? `<polygon points="${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}" fill="var(--gold)" stroke="var(--surface)" stroke-width="2.5"/>`
      : `<circle cx="${cx}" cy="${cy}" r="8" fill="${col}" stroke="var(--surface)" stroke-width="2.5"/>`;
    nodes += `<g class="mapnode${on ? ' on' : ''}" data-commit="${c.id}" tabindex="0" role="button" aria-label="${esc(label)}">
      ${c.id === headId ? `<circle cx="${cx}" cy="${cy}" r="13" fill="none" stroke="${ring}" stroke-width="1.5" opacity="0.6"/>` : ''}
      ${shape}
    </g>`;
  }

  const laneLabels = lanes.map(b => `
    <text x="10" y="${laneY(b) + 4}" font-size="11" font-weight="600" fill="${laneFor(b, det.branches)}">${esc(displayBranch(b, author).slice(0, 18))}</text>
    <line x1="${X0 - 24}" y1="${laneY(b)}" x2="${width - 30}" y2="${laneY(b)}" stroke="${laneFor(b, det.branches)}" stroke-width="1" opacity="0.14"/>`).join('');

  const first = commits[0];
  const last = commits[commits.length - 1];
  const axis = commits.length ? `
    <text x="${xOf.get(first.id)}" y="${height - 8}" font-size="10" fill="var(--faint)" text-anchor="middle">${esc(dayLabel(first.ts))}</text>
    <text x="${xOf.get(last.id)}" y="${height - 8}" font-size="10" fill="var(--faint)" text-anchor="middle">${esc(dayLabel(last.ts))}</text>` : '';

  const chosen = state.expandedId && byId[state.expandedId]
    ? `<div class="map-detail">${versionCard(byId[state.expandedId], det, { expanded: true })}</div>`
    : `<p class="map-hint">Streams are copies; each dot is a version, colored by who saved it. Choose a dot to see that version and act on it. Streams meeting is work being combined.</p>`;

  return `<div class="mapwrap"><svg class="braid" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="The document's copies as streams over time">
    ${laneLabels}${edges}${nodes}${axis}
  </svg></div>${chosen}`;
}

// The actions for one version, revealed by its row. What appears depends on
// where the version sits: the current version can take a note, a name, or a
// milestone; a version on another copy offers to be viewed or combined; and
// every version can be compared, exported, or brought back.
function layerActions(c, det, foreign) {
  const headId = det.branches[det.head];
  const acts = [];
  if (c.id === headId) {
    acts.push(`<button class="btn small" data-act="note" data-commit="${c.id}">Add note</button>`);
    acts.push(`<button class="btn small" data-act="name" data-commit="${c.id}">Name</button>`);
    acts.push(`<button class="btn small" data-act="publish" data-commit="${c.id}">Mark milestone</button>`);
  } else {
    acts.push(`<button class="btn small" data-act="name" data-commit="${c.id}">Name</button>`);
  }
  acts.push(`<button class="btn small" data-act="compare-prev" data-commit="${c.id}">What changed here</button>`);
  acts.push(`<button class="btn small" data-act="copy" data-commit="${c.id}" data-label="${esc(prettyLabel(c))}">Save a copy</button>`);
  if (!foreign) {
    acts.push(`<button class="btn small" data-act="revert" data-commit="${c.id}">Restore this</button>`);
    acts.push(`<button class="btn small" data-act="returned" data-commit="${c.id}" data-label="${esc(prettyLabel(c))}" title="Import a copy of this version that came back from outside review">Returned copy</button>`);
  } else {
    acts.push(`<button class="btn small" data-act="view-copy" data-commit="${c.id}" data-branch="${esc(c.branch)}">Go to this copy</button>`);
    acts.push(`<button class="btn small primary" data-act="combine-copy" data-commit="${c.id}" data-branch="${esc(c.branch)}">Combine into ${esc(displayBranch(det.head, state.settings.author))}</button>`);
  }
  return `<div class="layer-actions">${acts.join('')}</div>`;
}

function renderCompare(det) {
  const byId = Object.fromEntries(det.commits.map(c => [c.id, c]));
  const [oldId, newId] = state.compareResult.pair;
  const r = state.compareResult.result;
  const rowsHtml = r.rows.map(row => {
    if (row.type === 'same') return `<div class="diffrow same">${esc(row.text) || '&nbsp;'}</div>`;
    if (row.type === 'inserted') return `<div class="diffrow inserted"><span class="tag">Added</span>${esc(row.text)}</div>`;
    if (row.type === 'deleted') return `<div class="diffrow deleted"><span class="tag">Removed</span><del>${esc(row.text)}</del></div>`;
    if (row.type === 'movedFrom') return `<div class="diffrow moved"><span class="tag">Moved from here</span>${esc(row.text)}</div>`;
    if (row.type === 'movedTo') return `<div class="diffrow moved"><span class="tag">Moved to here</span>${esc(row.text)}</div>`;
    const inner = row.segments.map(s =>
      s.op === 'eq' ? esc(s.text) : s.op === 'ins' ? `<ins>${esc(s.text)}</ins>` : `<del>${esc(s.text)}</del>`
    ).join('');
    const moved = row.relocated ? ' (also moved)' : '';
    const media = row.mediaOnly ? ': picture or embedded object changed' : '';
    return `<div class="diffrow"><span class="tag" style="color:var(--faint)">Edited${moved}${media}</span>${inner}</div>`;
  }).join('');
  return `
    <div class="compare-hint">
      Comparing <b>&nbsp;${esc(prettyLabel(byId[oldId]))}&nbsp;</b> with <b>&nbsp;${esc(prettyLabel(byId[newId]))}&nbsp;</b>
      <span class="spacer" style="flex:1"></span>
      <button class="btn small" id="close-compare">Back to history</button>
    </div>
    <div class="diffstats">
      <span class="stat"><span class="chip ins"></span>${r.stats.inserted} added</span>
      <span class="stat"><span class="chip del"></span>${r.stats.deleted} removed</span>
      <span class="stat">${r.stats.edited} edited</span>
      <span class="stat"><span class="chip mov"></span>${r.stats.moved} moved</span>
    </div>
    ${rowsHtml}
    <div class="legend"><span><ins>underline</ins> means new text</span><span><del>strikethrough</del> means removed text</span><span>Changes are found even when Track Changes was off.</span></div>
  `;
}

// Open tasks float above done ones; within each group, newest first.
// The composer sits at the bottom so reading order matches work order.
function renderTasks(extras) {
  const items = [...extras.tasks].sort((a, b) => a.done - b.done || b.ts - a.ts);
  const list = items.map(t => `
    <div class="task ${t.done ? 'done' : ''}">
      <input type="checkbox" ${t.done ? 'checked' : ''} data-task="${t.id}" aria-label="Mark task done" />
      <span class="txt">${esc(t.text)}</span>
      <span class="meta">${t.assignee ? esc(t.assignee) : ''}${t.due ? ' · due ' + esc(t.due) : ''}</span>
    </div>`).join('') || '<p style="color:var(--faint)">No tasks yet. Add the first one below.</p>';
  return `${list}
    <div class="composer">
      <input id="task-text" type="text" placeholder="What needs doing?" aria-label="New task" />
      <input id="task-who" type="text" placeholder="Assignee" style="max-width:130px" aria-label="Assignee" />
      <button class="btn primary" id="task-add">Add task</button>
    </div>`;
}

// Comments in reverse time order. A comment tied to a version shows the
// version label as a link colored reference beside the author.
function renderDiscussion(det, extras) {
  const byId = Object.fromEntries(det.commits.map(c => [c.id, c]));
  const list = [...extras.discussions].sort((a, b) => b.ts - a.ts).map(c => `
    <div class="comment">
      <span class="avatar" style="--lane:${authorColor(c.author)}">${esc(initials(c.author))}</span><span class="who">${esc(c.author)}</span><span class="when">${relTime(c.ts)}</span>
      ${c.versionId && byId[c.versionId] ? `<span class="on">on ${esc(byId[c.versionId].label)}</span>` : ''}
      <div>${esc(c.text)}</div>
    </div>`).join('') || '<p style="color:var(--faint)">No discussion yet. Notes here stay with the document and travel along when you share it.</p>';
  return `${list}
    <div class="composer">
      <textarea id="comment-text" rows="2" placeholder="Write a note for collaborators" aria-label="New comment"></textarea>
      <button class="btn primary" id="comment-add">Post</button>
    </div>`;
}

// ---- Modals ------------------------------------------------------------------

// One modal container reused by every dialog. Focus moves to the first
// control on open; Escape and the scrim both close.
let modalOnClose = null;

function openModal(html, onClose = null) {
  $('#modal').innerHTML = html;
  $('#scrim').classList.add('open');
  modalOnClose = onClose;
  const first = $('#modal').querySelector('input, select, button');
  if (first) first.focus();
}

function closeModal() {
  $('#scrim').classList.remove('open');
  if (modalOnClose) { const fn = modalOnClose; modalOnClose = null; fn(); }
}

// The generic one field dialog: a title, one sentence of consequence,
// a text input, and OK. Enter submits.
function promptModal(title, lead, placeholder, onOk, value = '') {
  openModal(`
    <h3>${esc(title)}</h3>
    <p class="lead">${esc(lead)}</p>
    <input type="text" id="m-input" placeholder="${esc(placeholder)}" value="${esc(value)}" />
    <div class="row">
      <button class="btn" data-close>Cancel</button>
      <button class="btn primary" id="m-ok">OK</button>
    </div>`);
  $('#m-ok').addEventListener('click', () => {
    const v = $('#m-input').value.trim();
    if (v) { closeModal(); onOk(v); }
  });
  $('#m-input').addEventListener('keydown', e => { if (e.key === 'Enter') $('#m-ok').click(); });
}

// Merge always flows into the branch being viewed, so the person only
// chooses the source. The lead sentence states exactly what a conflict
// will look like before they commit to anything.
function mergeModal(det) {
  const others = Object.keys(det.branches).filter(b => b !== det.head);
  openModal(`
    <h3>Combine into ${esc(displayBranch(det.head, state.settings.author))}</h3>
    <p class="lead">Edits that touch different paragraphs combine silently. Where the same paragraph changed on both branches, the merged document shows both readings as Word tracked changes, one as a proposed deletion and one as a proposed insertion, each under its author\u2019s name. Settle them with Word\u2019s own Accept and Reject buttons.</p>
    <label for="m-source">Bring in changes from</label>
    <select id="m-source">${others.map(b => `<option value="${esc(b)}">${esc(displayBranch(b, state.settings.author))}</option>`).join('')}</select>
    <div class="row">
      <button class="btn" data-close>Cancel</button>
      <button class="btn primary" id="m-merge">Combine</button>
    </div>`);
  $('#m-merge').addEventListener('click', async () => {
    const source = $('#m-source').value;
    closeModal();
    const r = await docuherence.merge(state.selected, source, det.head);
    const docId = state.selected;
    const head = det.head;
    toast(r.conflicts
      ? `Combined; ${r.conflicts} disagreement${r.conflicts === 1 ? '' : 's'} await your Accept or Reject`
      : `Combined cleanly into one document`,
      { label: 'Open now', run: () => docuherence.openDocument(docId, head) });
    await select(docId);
  });
}

// The branch pill opens this picker. Switching checks the branch head
// out into the working file, so Word always shows the stream in view.
function branchSwitchModal(det) {
  openModal(`
    <h3>Copies of this document</h3>
    <p class="lead">Each copy is its own stream of versions of the same document. Open one to read or work in it; Combine folds a copy's work back into another.</p>
    <div class="choice">
      ${Object.keys(det.branches).map(b => `
        <button class="btn" data-switch="${esc(b)}" aria-pressed="${b === det.head}">
          <span class="lane" style="width:8px;height:8px;border-radius:50%;background:${laneFor(b, det.branches)}"></span>${esc(displayBranch(b, state.settings.author))}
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

// Low frequency housekeeping gathered behind one button, keeping the
// action row short (Hick) while leaving everything reachable in two
// clicks.
function moreModal(det) {
  openModal(`
    <h3>${esc(det.meta.title)}</h3>
    <p class="lead">Housekeeping for this document.</p>
    <div class="choice">
      <button class="btn" id="mm-publish">Mark a milestone</button>
      <button class="btn" id="mm-copy">Start a copy</button>
      <button class="btn" id="mm-import">Import a version</button>
      <button class="btn" id="mm-rename">Rename</button>
      <button class="btn" id="mm-collection">Move to collection</button>
      <button class="btn" id="mm-archive">${det.meta.archived ? 'Restore from archive' : 'Archive'}</button>
      <button class="btn danger" id="mm-delete">Remove this document\u2026</button>
    </div>
    <div class="row"><button class="btn" data-close>Close</button></div>`);
  $('#mm-publish').addEventListener('click', async () => {
    closeModal();
    const c = await docuherence.publish(state.selected);
    toast(`Marked as ${prettyLabel(c)}; it now wears the gold edge in the timeline`);
    await select(state.selected);
  });
  $('#mm-copy').addEventListener('click', () => {
    promptModal('Start a copy', 'A copy is a parallel stream of this same document, so two lines of work never trample each other. Give it a short name, such as counsel review.', 'Copy name', async v => {
      await docuherence.branch(state.selected, v.replace(/\s+/g, '-').toLowerCase());
      await select(state.selected);
      toast('Copy started; you are now viewing it');
    });
  });
  $('#mm-import').addEventListener('click', async () => {
    closeModal();
    const c = await docuherence.importVersion(state.selected);
    if (c) { toast(`Imported as ${prettyLabel(c)}`); await select(state.selected); }
  });
  $('#mm-rename').addEventListener('click', () => {
    promptModal('Rename document', 'The working file keeps its versions; only the display name changes.', 'New name',
      async v => { await docuherence.renameDocument(state.selected, v); await select(state.selected); }, det.meta.title);
  });
  $('#mm-collection').addEventListener('click', () => {
    promptModal('Move to collection', 'Collections group related documents in the sidebar. Type an existing name or a new one.', 'Collection name',
      async v => { await docuherence.setCollection(state.selected, v); await refresh(); }, det.meta.collection || '');
  });
  $('#mm-archive').addEventListener('click', async () => {
    closeModal();
    await docuherence.archiveDocument(state.selected, !det.meta.archived);
    await refresh();
  });
  $('#mm-delete').addEventListener('click', async () => {
    closeModal();
    const gone = await docuherence.deleteDocument(state.selected, det.meta.title);
    if (gone) { state.selected = null; state.detail = null; await refresh(); }
  });
}

// Settings: display name, appearance, color vision mode, and the
// collaboration folder. Changes apply on Save, not on click, so the
// person can explore without consequence.
// The small menu beside Open: pick which installed editor opens documents.
// The choice persists, and the button's own label follows it everywhere.
function editorChooserModal() {
  const s = state.settings;
  openModal(`
    <h3>Open documents with</h3>
    <p class="lead">Any of these saves .docx files in place, which is what makes automatic versions possible. Pages is absent because it converts documents instead of saving them back.</p>
    <div class="choice" id="ec-list">
      <button class="btn" data-v="" aria-pressed="${!s.editor}">System default</button>
      ${(state.editors || []).map(e => `<button class="btn" data-v="${esc(e.id)}" aria-pressed="${s.editor === e.id}">${esc(e.name)}</button>`).join('')}
    </div>
    <div class="row"><button class="btn" data-close>Close</button></div>`);
  $('#ec-list').addEventListener('click', async e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    state.settings = await docuherence.setSettings({ ...state.settings, editor: b.dataset.v });
    closeModal();
    render();
    toast(b.dataset.v ? `Documents will open in ${editorName()}` : 'Documents will open in the system default app');
  });
}


// The plain explanation of the light in the corner: what auto sharing is,
// what it costs (nothing), and the one choice that turns it on.
function syncModal() {
  const on = !!state.config.syncFolder;
  openModal(`
    <h3>Auto sharing</h3>
    <p class="lead">${on
      ? `Auto sharing is on. Docuherence drops your latest work into the shared folder about twice a minute and picks up everyone else\u2019s, so copies travel by themselves. It also carries the little "is editing now" signals, so you can see when a collaborator is in a document.`
      : `Auto sharing lets copies travel by themselves. Point every collaborator\u2019s Docuherence at one shared folder (a network drive, iCloud Drive, or any folder a service already syncs) and, about twice a minute, each person\u2019s latest work is dropped there and everyone else\u2019s is picked up. It also carries the "is editing now" signals. No server, no account; just a folder you already trust.`}</p>
    ${on ? `<p class="lead">Current folder: ${esc(state.config.syncFolder)}</p>` : ''}
    <div class="row">
      <button class="btn" data-close>Close</button>
      ${on ? '<button class="btn" id="sm-now">Check now</button>' : ''}
      ${on ? '<button class="btn" id="sm-off">Turn off</button>' : ''}
      <button class="btn primary" id="sm-choose">${on ? 'Change folder' : 'Choose a shared folder'}</button>
    </div>`);
  $('#sm-choose').addEventListener('click', async () => { closeModal(); await docuherence.setSyncFolder(); await refresh(); });
  const now = $('#sm-now');
  if (now) now.addEventListener('click', async () => {
    closeModal();
    const r = await docuherence.syncNow();
    await refresh();
    const count = Array.isArray(r) ? r.length : 0;
    toast(count
      ? `Picked up ${count} update${count === 1 ? '' : 's'} from the shared folder`
      : 'Checked the shared folder; nothing new to pick up');
  });
  const off = $('#sm-off');
  if (off) off.addEventListener('click', async () => { closeModal(); await docuherence.clearSyncFolder(); await refresh(); });
}

function settingsModal() {
  const s = state.settings;
  openModal(`
    <h3>Settings</h3>
    <p class="lead">Everything here stays on this Mac.</p>
    <label for="s-name">Your name on versions</label>
    <input type="text" id="s-name" value="${esc(s.author)}" placeholder="e.g. Jerry Garcia" />
    <label>Appearance</label>
    <div class="choice" id="s-theme">
      ${['system', 'light', 'dark'].map(t => `<button class="btn" data-v="${t}" aria-pressed="${s.theme === t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}
    </div>
    <label>Color vision</label>
    <div class="choice" id="s-cv">
      ${[['default', 'Default'], ['deuteranopia', 'Deuteranopia'], ['protanopia', 'Protanopia'], ['tritanopia', 'Tritanopia'], ['monochromacy', 'Monochromacy']]
        .map(([v, t]) => `<button class="btn" data-v="${v}" aria-pressed="${(s.colorVision || 'default') === v}">${t}</button>`).join('')}
    </div>
    <div class="sample" aria-hidden="true">
      <span>Text that was <ins>added</ins> and <del>removed</del>.</span>
      <span class="sample-lanes">Copies: <i class="dot-a"></i><i class="dot-b"></i><i class="dot-c"></i></span>
    </div>
    <p class="lead" style="margin-top:6px">Choices apply the moment you click them, as a preview. Added and removed text always carry underline and strikethrough as well, so meaning never depends on color.</p>
    <label>Open documents with</label>
    <div class="choice" id="s-editor">
      <button class="btn" data-v="" aria-pressed="${!s.editor}">System default</button>
      ${(state.editors || []).map(e => `<button class="btn" data-v="${esc(e.id)}" aria-pressed="${s.editor === e.id}">${esc(e.name)}</button>`).join('')}
    </div>
    <p class="lead" style="margin-top:6px">${(state.editors || []).length ? 'Any of these saves .docx files in place, which is what makes automatic versions possible.' : 'No compatible editors were found beyond the system default. Microsoft Word, LibreOffice, OnlyOffice, and WPS Office all work.'}</p>
    <label>Walkthrough</label>
    <div class="choice"><button class="btn" id="s-tour">Show the walkthrough</button></div>
    <label>Collaboration folder</label>
    <div class="choice">
      <button class="btn" id="s-sync">${state.config.syncFolder ? 'Change folder' : 'Choose a shared folder'}</button>
      ${state.config.syncFolder ? '<button class="btn" id="s-sync-off">Turn off</button>' : ''}
    </div>
    <p class="lead" style="margin-top:6px">${state.config.syncFolder ? esc(state.config.syncFolder) : 'Point every machine at one folder (a network drive, iCloud, or a USB stick) and Docuherence exchanges versions through it automatically. No server, no account, any number of collaborators.'}</p>
    <div class="row">
      <button class="btn" data-close>Cancel</button>
      <button class="btn primary" id="s-save">Save settings</button>
    </div>`,
    // Closing without saving reverts any previewed appearance back to the
    // stored settings, so Cancel truly cancels.
    () => { applyTheme(); render(); });
  let theme = s.theme, cv = s.colorVision || 'default', editor = s.editor || '';
  $('#s-editor').addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (b === null) return;
    editor = b.dataset.v;
    $('#s-editor').querySelectorAll('.btn').forEach(x => x.setAttribute('aria-pressed', x === b));
  });
  const preview = () => {
    const mode = theme === 'system'
      ? (darkQuery.matches ? 'dark' : 'light') : theme;
    document.documentElement.dataset.theme = mode;
    document.documentElement.dataset.cv = cv;
    render();
  };
  $('#s-theme').addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    theme = b.dataset.v;
    $('#s-theme').querySelectorAll('.btn').forEach(x => x.setAttribute('aria-pressed', x === b));
    preview();
  });
  $('#s-cv').addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    cv = b.dataset.v;
    $('#s-cv').querySelectorAll('.btn').forEach(x => x.setAttribute('aria-pressed', x === b));
    preview();
  });
  // Opening the walkthrough from here clears the settings revert hook, so
  // any previewed appearance carries into the tour rather than snapping back.
  $('#s-tour').addEventListener('click', () => { modalOnClose = null; openTour(); });
  $('#s-sync').addEventListener('click', async () => { await docuherence.setSyncFolder(); await refresh(); settingsModal(); });
  const off = $('#s-sync-off');
  if (off) off.addEventListener('click', async () => { await docuherence.clearSyncFolder(); await refresh(); settingsModal(); });
  $('#s-save').addEventListener('click', async () => {
    state.settings = await docuherence.setSettings({ ...state.settings, theme, colorVision: cv, editor, author: $('#s-name').value.trim() });
    modalOnClose = null;
    applyTheme();
    closeModal();
    render();
  });
}


// ---- Step by step guides -----------------------------------------------------
// Task oriented instructions, one action per step with what to expect after
// it, following minimalist instruction research: people learn tools by
// doing real tasks with brief, concrete direction, not by reading concepts.
// Every step names the exact button and describes the exact result.

const GUIDES = {
  versions: {
    title: 'Keep and use versions',
    lead: 'The everyday loop: write, save, and let the timeline take care of remembering.',
    steps: [
      { art: 'addcard', t: 'Press <b>Add a document</b> in the left sidebar and pick your Word file.', e: 'The document appears in the list with Version 1 already recorded. Your original file is never touched.' },
      { art: 'openapp', t: 'Press <b>Open to edit</b>.', e: 'The document opens in your editor. Docuherence watches quietly in the background.' },
      { art: 'autosave', t: 'Write and save exactly as you always do.', e: 'Within a second or two of each save, a new version appears in the timeline under your name: Version 2, Version 3, and so on. Identical saves are skipped.' },
      { art: 'note', t: 'After a meaningful save, press <b>Add note</b> in the little message that pops up, or click the version and press <b>Add note</b>.', e: 'Your note (such as: Updated the pricing table) rides on that version for everyone who ever receives the document.' },
      { art: 'tag', t: 'Click any important version and press <b>Name</b> to title it, such as Board draft.', e: 'The name appears in bold beside the version, and in the sidebar while it is the latest.' },
      { art: 'diff', t: 'Click any version and press <b>What changed here</b>.', e: 'A comparison opens: new text underlined, removed text struck through, moved paragraphs labeled. This works even when Track Changes was off.' },
      { art: 'restore', t: 'To go back, click an older version and press <b>Restore this</b>.', e: 'It returns as the newest version on top. Nothing is ever deleted; the versions in between all remain.' },
      { art: 'milestone', t: 'When a draft is finished, click the current version and press <b>Mark milestone</b>.', e: 'It becomes Milestone 1 with a gold edge, easy to find forever.' },
    ],
  },
  'collab-file': {
    title: 'Collaborate by sending a file',
    lead: 'No accounts, no server. The document travels as one file that carries its whole history.',
    steps: [
      { art: 'package', t: 'Press <b>Share</b> on the document.', e: 'Docuherence saves a single file ending in .docu. It holds the document and every version.' },
      { art: 'send', t: 'Send that file any way you like: AirDrop, email, a message, a USB stick.', e: 'Nothing else leaves your Mac. This file is the only thing that ever travels.' },
      { art: 'receive', t: 'Your collaborator opens Docuherence and presses <b>Receive a document</b>, then picks your file.', e: 'The document appears for them with the same history you have.' },
      { art: 'autosave', t: 'They press <b>Open to edit</b>, write, and save as usual.', e: 'Their saves stack up as versions under their own name, on their own copy. Your work is untouched.' },
      { art: 'sendback', t: 'They press <b>Share</b> and send the file back to you.', e: 'One file again, now carrying their work as well.' },
      { art: 'arrive', t: 'You press <b>Receive a document</b> and pick their file.', e: 'Their versions appear in your timeline under their name, in their own color. Nothing of yours changes until you say so.' },
      { art: 'threads', t: 'When you are ready, click one of their versions and press <b>Combine</b>.', e: 'Their work folds into yours as a new version. Where you both changed the same paragraph, the document keeps both readings as ordinary tracked changes.' },
      { art: 'accept', t: 'Open the document and settle any tracked changes with <b>Accept</b> and <b>Reject</b>, as you would in any Word document. Save when done.', e: 'That save becomes the next version, and the document is one again.' },
    ],
  },
  'collab-folder': {
    title: 'Collaborate through a shared folder',
    lead: 'Point everyone at one folder and the files carry themselves.',
    steps: [
      { art: 'folderpick', t: 'Open <b>Settings</b> and choose a collaboration folder that everyone can reach: a network drive, iCloud Drive, or a folder synced by any service you already use.', e: 'The sync light in the bottom left corner turns on.' },
      { art: 'folder', t: 'Each collaborator opens their own Docuherence Settings and picks the same folder.', e: 'Everyone is now connected through that folder, with no account and no server.' },
      { art: 'autosave', t: 'Work exactly as usual.', e: 'About twice a minute, Docuherence drops your latest work into the folder and picks up everyone else\u2019s.' },
      { art: 'arrive', t: 'Watch arriving work appear in your timeline under each person\u2019s name, in their own color.', e: 'Combine any of it whenever you are ready, exactly as with a received file.' },
      { art: 'calm', t: 'Leave it running; there is nothing to tend.', e: 'If the folder is unreachable for a while, nothing is lost; the exchange resumes on its own when the folder returns.' },
    ],
  },
  review: {
    title: 'Send to an outside reviewer',
    lead: 'A client or counsel gets a clean file with no history attached, and you see exactly what they changed.',
    steps: [
      { art: 'copyout', t: 'Click the version you want reviewed and press <b>Save a copy</b>.', e: 'A plain Word file is saved, with none of your history or notes inside it.' },
      { art: 'send', t: 'Send that file to your reviewer.', e: 'They can edit it in any Word compatible app; they never need Docuherence.' },
      { art: 'receive', t: 'When their marked up file comes back, click that same version and press <b>Returned copy</b>, then pick their file.', e: 'Their changes arrive as a review copy, grown from exactly the version they were sent.' },
      { art: 'diff', t: 'Click their version and press <b>What changed here</b>.', e: 'You see precisely what they touched, word by word, even if they never turned on Track Changes.' },
      { art: 'threads', t: 'Press <b>Combine</b> when you are ready.', e: 'Their accepted work folds into your document like any other copy\u2019s.' },
    ],
  },
};

// A guide walks its steps as slides, one instruction and one expectation
// per screen with its own small animated scene, in the same voice as the
// first run walkthrough. The whole list stays one click away for people
// who want it open beside the app as a reference.
let guideState = { id: null, step: 0, view: 'slides' };

function guideModal(id, step = 0, view = 'slides') {
  guideState = { id, step, view };
  const g = GUIDES[id];
  if (view === 'list') {
    openModal(`
      <div class="guide">
        <div class="guide-top">
          <button class="btn quiet small" id="g-back">Back to help</button>
          <button class="btn quiet small" id="g-slides">View as slides</button>
        </div>
        <h3>${esc(g.title)}</h3>
        <p class="lead">${esc(g.lead)}</p>
        <ol class="guide-steps">
          ${g.steps.map(s => `<li><div class="g-do">${s.t}</div><div class="g-see">${s.e}</div></li>`).join('')}
        </ol>
        <div class="row"><button class="btn primary" data-close>Done</button></div>
      </div>`);
    $('#g-back').addEventListener('click', helpModal);
    $('#g-slides').addEventListener('click', () => guideModal(id, 0, 'slides'));
    return;
  }
  const s = g.steps[step];
  const last = step === g.steps.length - 1;
  openModal(`
    <div class="tour guide-slides">
      <div class="guide-top">
        <button class="btn quiet small" id="g-back">Back to help</button>
        <button class="btn quiet small" id="g-list">See all steps as a list</button>
      </div>
      <div class="tour-art art-${s.art}" aria-hidden="true">${tourArt(s.art)}</div>
      <div class="g-count">Step ${step + 1} of ${g.steps.length}</div>
      <div class="g-do g-do-slide">${s.t}</div>
      <div class="g-see g-see-slide">${s.e}</div>
      <div class="tour-dots" role="tablist" aria-label="Guide progress">
        ${g.steps.map((_, i) => `<button class="dot ${i === step ? 'on' : ''}" data-dot="${i}" aria-label="Step ${i + 1}"></button>`).join('')}
      </div>
      <div class="row tour-row">
        <span class="spacer" style="flex:1"></span>
        ${step > 0 ? '<button class="btn" id="g-prev">Back</button>' : ''}
        ${last ? '<button class="btn primary" data-close>Done</button>' : '<button class="btn primary" id="g-next">Next</button>'}
      </div>
    </div>`);
  $('#g-back').addEventListener('click', helpModal);
  $('#g-list').addEventListener('click', () => guideModal(id, 0, 'list'));
  $('#modal').querySelectorAll('[data-dot]').forEach(d =>
    d.addEventListener('click', () => guideModal(id, Number(d.dataset.dot), 'slides')));
  const prev = $('#g-prev'); if (prev) prev.addEventListener('click', () => guideModal(id, step - 1, 'slides'));
  const next = $('#g-next'); if (next) next.addEventListener('click', () => guideModal(id, step + 1, 'slides'));
}

function helpModal() {
  openModal(`
    <h3>Help</h3>
    <div class="help">
      <div class="privacy"><b>Privacy, first.</b> Docuherence runs entirely on this Mac. It has no server, no account, and no network code. Your documents and their history live in a folder you own, and the only thing that ever leaves is a document file you send yourself.</div>

      <h4>Step by step guides</h4>
      <div class="guide-cards">
        <button class="guide-card" data-guide="versions">${icon('doc')}<b>Keep and use versions</b><span>8 short steps</span></button>
        <button class="guide-card" data-guide="collab-file">${icon('share')}<b>Collaborate by sending a file</b><span>8 short steps</span></button>
        <button class="guide-card" data-guide="collab-folder">${icon('inbox')}<b>Collaborate through a shared folder</b><span>5 short steps</span></button>
        <button class="guide-card" data-guide="review">${icon('import')}<b>Send to an outside reviewer</b><span>5 short steps</span></button>
      </div>

      <h4>Quick answers</h4>
      <ul>
        <li><b>No version after saving?</b> Identical saves are skipped on purpose. If the editor lost the file, press Open to edit again.</li>
        <li><b>What is a copy?</b> A parallel stream of the same document, shown under its owner's name, so two lines of work never trample each other. Combine folds one back in.</li>
        <li><b>A disagreement after combining?</b> The document keeps both readings as ordinary tracked changes; settle them with Accept and Reject in your editor.</li>
        <li><b>A picture missing after combining?</b> Pictures cross over with their paragraphs. If one fails to appear, its file was absent on the sending side; restore it from the source version, which keeps everything.</li>
        <li><b>A stray file in the collaboration folder?</b> Anything that is not a Docuherence document file is ignored.</li>
        <li><b>Which editors work?</b> Microsoft Word, LibreOffice, OnlyOffice, and WPS Office, or the system default. Pick one under the small arrow beside Open, or in Settings.</li>
      </ul>
    </div>
    <div class="row"><button class="btn primary" data-close>Close</button></div>`);
  $('#modal').querySelectorAll('[data-guide]').forEach(b =>
    b.addEventListener('click', () => guideModal(b.dataset.guide)));
}

// ---- Walkthrough -----------------------------------------------------------
// An eight step tour with small animated vignettes, shown once on first run
// and available again from Settings or the empty state. Each step is one
// picture and one sentence; the person can leave at any point.

const TOUR = [
  { art: 'stack', h: 'Welcome to Docuherence', p: 'Docuherence keeps every version of your Word documents, on your own Mac. Nothing is sent anywhere unless you send it yourself.' },
  { art: 'addcard', h: 'Bring a document in', p: 'Add a document that already exists, start a new one, or receive one that a collaborator sent you. All three live in the left sidebar.' },
  { art: 'autosave', h: 'Then just write as usual', p: 'Press Open to edit (Word, LibreOffice, or whichever editor you choose) and work as you always do. Each save quietly becomes a version here, with your name and the time.' },
  { art: 'diff', h: 'Nothing is ever lost', p: 'Compare any two versions to see what changed, word by word. Bring an older version back any time; it returns as a new version on top.' },
  { art: 'send', h: 'Share it as one file', p: 'Press Share and the whole document, history and all, becomes a single file. Send it by AirDrop, email, or a USB stick; your collaborator presses Receive a document.' },
  { art: 'arrive', h: 'Their work arrives beside yours', p: 'When their file comes back, their versions appear right in your timeline under their name and color, as their own copy. Your work is never touched until you say so.' },
  { art: 'threads', h: 'Combine when you are ready', p: 'One click folds their copy into yours. Where you both changed the same paragraph, the document shows both readings as tracked changes, and you settle them with Accept and Reject.' },
  { art: 'folder', h: 'Or let a shared folder do the carrying', p: 'Point everyone at one shared folder in Settings (a network drive or iCloud works) and copies travel by themselves. Try the sample document to see all of this with no one else needed.' },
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
      <h3>${s.h}</h3>
      <p class="tour-p">${s.p}</p>
      <div class="tour-dots" role="tablist" aria-label="Walkthrough progress">
        ${TOUR.map((_, i) => `<button class="dot ${i === tourStep ? 'on' : ''}" data-dot="${i}" aria-label="Step ${i + 1}"></button>`).join('')}
      </div>
      <div class="row tour-row">
        <button class="btn quiet" id="tour-skip">Skip</button>
        <span class="spacer" style="flex:1"></span>
        ${tourStep > 0 ? '<button class="btn" id="tour-back">Back</button>' : ''}
        ${last
          ? `<button class="btn" id="tour-demo">${icon('sample')}Open the sample</button>
             <button class="btn primary" id="tour-done">Start</button>`
          : '<button class="btn primary" id="tour-next">Next</button>'}
      </div>
    </div>`,
    () => finishTour());
  const go = (n) => { tourStep = n; modalOnClose = null; renderTour(); };
  $('#modal').querySelectorAll('[data-dot]').forEach(d =>
    d.addEventListener('click', () => go(Number(d.dataset.dot))));
  $('#tour-skip').addEventListener('click', closeModal);
  const back = $('#tour-back'); if (back) back.addEventListener('click', () => go(tourStep - 1));
  const next = $('#tour-next'); if (next) next.addEventListener('click', () => go(tourStep + 1));
  const done = $('#tour-done'); if (done) done.addEventListener('click', closeModal);
  const demo = $('#tour-demo'); if (demo) demo.addEventListener('click', async () => {
    closeModal();
    const docId = await docuherence.createDemo();
    await refresh();
    select(docId);
    toast('This sample is fully working: compare, combine, and press every button freely');
  });
}

// Marks the walkthrough as seen so it greets a person exactly once; it stays
// one click away in Settings afterwards.
async function finishTour() {
  if (state.settings && !state.settings.tourSeen) {
    state.settings = await docuherence.setSettings({ ...state.settings, tourSeen: true });
  }
}

// The vignettes are small scenes built from plain elements and animated in
// CSS, so they stay crisp at any size, honor reduced motion, and follow the
// theme. Each one echoes the part of the interface it explains.
function tourArt(kind) {
  const scenes = {
    // Three sheets settling into a stack: versions accumulating.
    stack: '<div class="sheet s1"></div><div class="sheet s2"></div><div class="sheet s3"><i></i><i></i><i class="short"></i></div>',
    // The sidebar gaining a new document row.
    addcard: '<div class="list"><div class="li"></div><div class="li"></div><div class="li new"><i></i></div></div>',
    // The open button pressing, and the editor window appearing beside it.
    openapp: '<div class="appbtn">Open to edit</div><div class="wdoc side">W</div>',
    // Saves in the editor becoming layers on a growing stack.
    autosave: '<div class="wdoc">W</div><div class="drop-layer"></div><div class="stack-mini"><div></div><div></div></div>',
    // A page whose changes reveal themselves: added and removed lines.
    diff: '<div class="page"><i></i><i class="ins"></i><i></i><i class="del"></i><i class="short"></i></div>',
    // A note writing itself onto a version row.
    note: '<div class="li tagged"><i></i></div><div class="written"></div>',
    // A name stamping onto a version row.
    tag: '<div class="li tagged"><i></i></div><div class="nametag">Board draft</div>',
    // An older sheet arcing back to the top of the stack.
    restore: '<div class="stack-mini rs"><div></div><div></div><div class="top"></div></div><svg class="loop" viewBox="0 0 260 150" fill="none"><path d="M186 96 C232 96 232 44 156 44 L136 44" stroke-dasharray="5 5"/><path d="M145 36 136 44 145 52"/></svg>',
    // The milestone diamond taking its place.
    milestone: '<div class="gem"></div><i class="ray r1"></i><i class="ray r2"></i><i class="ray r3"></i>',
    // A document and its history folding into one small file.
    package: '<div class="sheet s3 pk"><i></i><i></i><i class="short"></i></div><div class="pkfile">.docu</div>',
    // The file arcing away to someone else.
    send: '<div class="envelope"></div><svg class="arc" viewBox="0 0 260 90" fill="none"><path d="M46 70 C100 12 160 12 214 70" stroke-dasharray="4 6"/></svg><div class="sheet-fly"></div>',
    // The same arc, coming home.
    sendback: '<div class="envelope right"></div><svg class="arc" viewBox="0 0 260 90" fill="none"><path d="M46 70 C100 12 160 12 214 70" stroke-dasharray="4 6"/></svg><div class="sheet-fly back"></div>',
    // A file dropping into the receiving tray.
    receive: '<div class="tray"></div><div class="dropfile"></div>',
    // Their named row sliding in beside familiar ones.
    arrive: '<div class="mini-list"><div class="mli mine"></div><div class="mli mine"></div><div class="mli theirs"><b>JG</b><i></i></div></div>',
    // Two streams meeting: the combine itself.
    threads: '<svg viewBox="0 0 260 110" fill="none"><path class="lane-a" d="M30 55 C75 55 75 26 130 26 C185 26 185 55 230 55"/><path class="lane-b" d="M30 55 C75 55 75 84 130 84 C185 84 185 55 230 55"/><circle class="knot-a" cx="30" cy="55" r="7"/><circle class="knot-b" cx="230" cy="55" r="7"/></svg>',
    // Tracked changes settled: the kept reading stays, the other fades.
    accept: '<div class="page tc"><i></i><i class="ins"></i><i class="del fade"></i></div><div class="verdict yes">\u2713</div>',
    // Choosing the shared folder.
    folderpick: '<div class="folder big"></div><div class="verdict yes pick">\u2713</div>',
    // Files carrying themselves between two people through the folder.
    folder: '<div class="folder"></div><div class="hop h1"></div><div class="hop h2"></div><div class="person p1">You</div><div class="person p2">JG</div>',
    // At rest: everything running on its own.
    calm: '<div class="calmring"></div><div class="verdict yes calm">\u2713</div>',
    // A clean copy peeling away from the original, history left behind.
    copyout: '<div class="sheet s2 co"></div><div class="sheet s3 co2"><i></i><i class="short"></i></div>',
  };
  return `<div class="stage">${scenes[kind] || ''}</div>`;
}


// The map speaks on hover without the browser's polite one second delay:
// one shared tooltip element, filled from the node's accessible label and
// shown at once on hover or keyboard focus.
const tip = document.createElement('div');
tip.className = 'tipbox';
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

// ---- Toasts ------------------------------------------------------------------

// Transient status. Four seconds, bottom right, announced politely to
// screen readers through the container's aria-live region.
function toast(msg, action = null) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  if (action) {
    const b = document.createElement('button');
    b.className = 'toast-act';
    b.textContent = action.label;
    b.addEventListener('click', () => { el.remove(); action.run(); });
    el.appendChild(b);
  }
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), action ? 9000 : 4200);
}

// ---- Wiring --------------------------------------------------------------------

// Sidebar action labels share one shape, verb first then "document", so
// the three entrances read as versions of a single idea: get a document in
// here. Icons distinguish the three at a glance.
$('#btn-track').innerHTML = `${icon('add')}Add a document`;
$('#btn-new').innerHTML = `${icon('doc')}<span>New document</span>`;
$('#btn-receive').innerHTML = `${icon('inbox')}<span>Receive a document</span>`;

$('#search').addEventListener('input', e => { state.query = e.target.value; renderSidebar(); });

$('#doclist').addEventListener('click', e => {
  const item = e.target.closest('[data-doc]');
  if (!item) return;
  // Choosing the already open document closes it again, returning to the
  // home screen; there is always a way back out.
  if (item.dataset.doc === state.selected) {
    state.selected = null; state.detail = null; render();
  } else {
    select(item.dataset.doc);
  }
});

// The empty state offers the same entrances as the sidebar, plus the sample
// document, so a person who ignores the sidebar entirely is still one click
// from a working start.
$('#main').addEventListener('click', async e => {
  if (e.target.closest('#btn-track-empty')) $('#btn-track').click();
  if (e.target.closest('#btn-demo')) {
    const docId = await docuherence.createDemo();
    await refresh();
    select(docId);
    toast('This sample is fully working: compare versions, combine the copy from Jerry Garcia, and press every button freely');
  }
  if (e.target.closest('#btn-tour')) openTour();
});

// ---- Sidebar wiring --------------------------------------------------
$('#btn-track').addEventListener('click', async () => {
  const id = await docuherence.addDocumentDialog();
  if (id) { await refresh(); select(id); toast('Document added; version v0.0.1 recorded'); }
});

$('#btn-new').addEventListener('click', () => {
  promptModal('New document', 'A blank Word document, tracked from its first save.', 'Document title', async v => {
    const id = await docuherence.createDocument(v);
    await refresh();
    select(id);
  });
});

$('#btn-receive').addEventListener('click', async () => {
  const r = await docuherence.importBundle();
  if (!r) return;
  await refresh();
  await select(r.docId);
  // Choose the newest version that is not this person's own, so the
  // arrival is already open on the map with Combine in reach.
  const det = state.detail;
  if (det) {
    const arrived = [...det.commits]
      .filter(c => c.author !== state.settings.author)
      .sort((x, y) => y.ts - x.ts)[0];
    if (arrived) { state.expandedId = arrived.id; renderMain(); }
  }
  toast(`Received "${r.title}" from ${r.from}${r.commitsAdded ? `; ${r.commitsAdded} new version${r.commitsAdded === 1 ? '' : 's'} arrived` : ''}`);
});

$('#btn-help').innerHTML = icon('help');
$('#btn-settings').innerHTML = icon('gear');
$('#sync-status').addEventListener('click', syncModal);
$('#btn-settings').addEventListener('click', settingsModal);
$('#btn-help').addEventListener('click', helpModal);

$('#scrim').addEventListener('click', e => {
  if (e.target === e.currentTarget || e.target.closest('[data-close]')) closeModal();
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  // Escape peels back one level: an open dialog first, then the open
  // document, back to the home screen.
  if ($('#scrim').classList.contains('open')) { closeModal(); return; }
  if (state.selected) { state.selected = null; state.detail = null; render(); }
});

// Delegated clicks inside the main column.
// ---- Document view wiring --------------------------------------------
// A single delegated listener covers every control inside the main
// column, which survives the constant re-rendering of the pane.
$('#main').addEventListener('click', async e => {
  const det = state.detail;
  if (!det) return;
  const t = e.target;

  const tab = t.closest('[data-tab]');
  if (tab) { state.tab = tab.dataset.tab; state.compareResult = null; renderMain(); return; }

  if (t.closest('#a-open')) { await docuherence.openDocument(state.selected, det.head); toast(`Opened in ${editorName()}; every save records a version`); return; }
  if (t.closest('#a-compare')) {
    state.compareMode = !state.compareMode;
    state.compareSel = [];
    state.compareResult = null;
    renderMain();
    return;
  }
  if (t.closest('#a-merge')) { mergeModal(det); return; }
  if (t.closest('#a-publish')) {
    const c = await docuherence.publish(state.selected);
    toast(`Published as ${c.label}`);
    await select(state.selected);
    return;
  }
  if (t.closest('#a-share')) {
    const p = await docuherence.exportBundle(state.selected, det.meta.title);
    if (p) { toast('Document file saved; send it by AirDrop, email, or any way you like'); docuherence.reveal(p); }
    return;
  }
  if (t.closest('#a-more')) { moreModal(det); return; }
  if (t.closest('#a-open-with')) { editorChooserModal(); return; }
  if (t.closest('#branch-pill')) { branchSwitchModal(det); return; }

  const chip = t.closest('[data-copy]');
  if (chip) { state.copyFilter = chip.dataset.copy; state.expandedId = null; renderMain(); return; }

  const tv = t.closest('[data-tv]');
  if (tv) { state.timelineView = tv.dataset.tv; renderMain(); return; }

  const node = t.closest('.mapnode');
  if (node) {
    const id = node.dataset.commit;
    state.expandedId = state.expandedId === id ? null : id;
    renderMain();
    return;
  }

  const act = t.closest('[data-act]');
  if (act) {
    const commitId = act.dataset.commit;
    if (act.dataset.act === 'name') {
      promptModal('Name this version', 'A short title, such as Board draft or Sent to counsel.', 'Version name', async v => {
        await docuherence.nameVersion(state.selected, commitId, v);
        await select(state.selected);
      });
    } else if (act.dataset.act === 'copy') {
      const p = await docuherence.exportVersion(state.selected, commitId, act.dataset.label, det.meta.title);
      if (p) toast('Copy saved');
    } else if (act.dataset.act === 'note') {
      promptModal('What changed in this version?', 'A short note for the timeline, such as: Updated pricing table.', 'Describe the change', async v => {
        await docuherence.describeVersion(state.selected, commitId, v);
        await select(state.selected);
      });
    } else if (act.dataset.act === 'publish') {
      const c = await docuherence.publish(state.selected);
      toast(`Marked as ${prettyLabel(c)}; it now wears the gold edge in the timeline`);
      await select(state.selected);
    } else if (act.dataset.act === 'compare-prev') {
      const byId = Object.fromEntries(det.commits.map(x => [x.id, x]));
      const parent = (byId[commitId].parents || [])[0];
      if (!parent) { toast('This is the very first version; there is nothing earlier to compare against'); return; }
      const result = await docuherence.compare(state.selected, parent, commitId);
      state.compareResult = { pair: [parent, commitId], result };
      state.expandedId = null;
      renderMain();
    } else if (act.dataset.act === 'view-copy') {
      await docuherence.checkout(state.selected, act.dataset.branch);
      await select(state.selected);
      toast(`Now viewing ${displayBranch(act.dataset.branch, state.settings.author)}`);
    } else if (act.dataset.act === 'combine-copy') {
      const r = await docuherence.merge(state.selected, act.dataset.branch, det.head);
      const docId = state.selected;
      const head = det.head;
      toast(r.conflicts
        ? `Combined; ${r.conflicts} disagreement${r.conflicts === 1 ? '' : 's'} await your Accept or Reject`
        : `Combined cleanly into one document`,
        { label: 'Open now', run: () => docuherence.openDocument(docId, head) });
      await select(docId);
    } else if (act.dataset.act === 'returned') {
      const r = await docuherence.importReturned(state.selected, commitId);
      if (r) {
        toast(`Their copy arrived as ${displayBranch(r.branch, state.settings.author)}; compare it or combine it in`);
        await select(state.selected);
      }
    } else if (act.dataset.act === 'revert') {
      await docuherence.revert(state.selected, commitId);
      toast(`Restored; it is now the newest version`);
      await select(state.selected);
    }
    return;
  }

  const layer = t.closest('[data-commit]');
  if (layer) {
    const id = layer.dataset.commit;
    if (state.compareMode) {
      if (state.compareSel.includes(id)) state.compareSel = state.compareSel.filter(x => x !== id);
      else if (state.compareSel.length < 2) state.compareSel.push(id);
    } else {
      state.expandedId = state.expandedId === id ? null : id;
    }
    renderMain();
    return;
  }
  // The pair is ordered by timestamp before comparing, so the older
  // version is always the left side regardless of click order.
  if (t.closest('#run-compare')) {
    const byId = Object.fromEntries(det.commits.map(c => [c.id, c]));
    const [x, y] = state.compareSel;
    const pair = byId[x].ts <= byId[y].ts ? [x, y] : [y, x];
    const result = await docuherence.compare(state.selected, pair[0], pair[1]);
    state.compareResult = { pair, result };
    state.compareMode = false;
    renderMain();
    return;
  }
  if (t.closest('#close-compare')) { state.compareResult = null; renderMain(); return; }

  if (t.closest('#task-add')) {
    const text = $('#task-text').value.trim();
    if (!text) return;
    await docuherence.addTask(state.selected, { text, assignee: $('#task-who').value.trim() });
    await select(state.selected);
    state.tab = 'tasks';
    renderMain();
    return;
  }
  if (t.closest('#comment-add')) {
    const text = $('#comment-text').value.trim();
    if (!text) return;
    await docuherence.addComment(state.selected, { text });
    await select(state.selected);
    state.tab = 'discussion';
    renderMain();
    return;
  }
});

$('#main').addEventListener('change', async e => {
  const box = e.target.closest('[data-task]');
  if (box) {
    await docuherence.setTaskDone(state.selected, box.dataset.task, box.checked);
    await select(state.selected);
    state.tab = 'tasks';
    renderMain();
  }
});

// Keyboard: Enter toggles selection while comparing.
$('#main').addEventListener('keydown', e => {
  if (e.key === 'Enter' && state.compareMode) {
    const layer = e.target.closest('[data-commit]');
    if (layer) layer.click();
  }
});

// Push events from the machine keep the view live.
// ---- Push events -----------------------------------------------------
// The main process announces saves from Word and bundle arrivals; the
// view refreshes itself rather than trusting any payload details.
docuherence.onChange(() => refresh());
docuherence.onVersionRecorded(async p => {
  if (p.parallelBranch) {
    // The branch moved while the file was open in Word, so the save landed
    // on a parallel branch. Explaining that here, at the moment it happens,
    // is what keeps the split timeline from ever feeling mysterious.
    toast(`New work arrived while you were editing, so your save was kept safely as its own copy. Combine it in whenever you are ready.`);
  } else {
    toast(`${prettyLabel({ label: p.label })} saved from ${editorName()}`, {
      label: 'Add note',
      run: () => promptModal('What changed in this version?',
        'A short note for the timeline, such as: Updated pricing table.',
        'Describe the change', async v => {
          await docuherence.describeVersion(p.docId, p.commitId, v);
          if (p.docId === state.selected) await select(state.selected); else refresh();
        }),
    });
  }
  if (p.docId === state.selected) await select(state.selected); else refresh();
});
docuherence.onBundlesArrived(async arrived => {
  for (const b of arrived) toast(`New versions of "${b.title}" arrived from ${b.from}`);
  refresh();
});

// The walkthrough greets a person exactly once, on their first run, and
// afterwards waits quietly in Settings and on the empty screen.
refresh().then(() => {
  if (state.settings && !state.settings.tourSeen) openTour();
});
