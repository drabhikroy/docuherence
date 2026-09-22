// lexicon.mjs
// The house writing standard, kept as data so the gate and the documentation
// cannot drift apart. Every rule here applies to code comments, interface
// copy, documentation, changelogs, and release notes alike.

// Words that read as assembled rather than written. Stems, so inflections are
// caught without listing each one.
export const BANNED = [
  'actionabl', 'aim', 'aimed', 'aiming', 'align', 'bolster', 'commendabl',
  'delve', 'drawn', 'enabl', 'encompass', 'enhanc', 'ensur', 'equip',
  'esteem', 'facilitat', 'foster', 'functionalit', 'grasp', 'guarante',
  'influenc', 'instrumental', 'intersection', 'intricat', 'invaluabl',
  'journey', 'landscape', 'leverag', 'maximiz', 'meticulous', 'multifacet',
  'nuanc', 'passionat', 'pivotal', 'plethora', 'realm', 'rigor',
  'sacrific', 'seamless', 'showcas', 'strengthen', 'striv', 'synerg',
  'transformativ', 'translat', 'tweak', 'utiliz', 'vital',
];

// "Drawn" carries a carve out. It is banned in the derivation sense, as in
// drawn from a source, and allowed for actual rendering, as in a line drawn
// on a page, which graphics code needs to say.
export const RENDERING_SENSE = /\b(?:drawn (?:on|to|in|across|at|with|by hand)|drawn as)\b/i;

// CSS properties whose names contain a banned stem. A line using one of these
// is judged on the rest of its text.
export const PROPERTY_EXEMPTIONS = /(?:align-items|align-self|text-align|vertical-align|align-content|place-items)/;

export const CONTRACTIONS =
  /\b(?:do|does|is|are|was|were|has|have|had|would|could|should|will|ca|wo|did)n't\b|\b(?:it|that|there|here|what|who|let|he|she)'s\b|\b(?:you|we|they)'(?:re|ll|ve|d)\b|\bI'(?:m|ll|ve|d)\b/i;

export const DASHES = /[\u2014\u2013]/;

// Spellings from outside American English. The project writes American
// English throughout: color, behavior, recognize, labeled, toward. Listed as
// whole words rather than by ending, since a rule such as "no -ise" would
// also catch promise, otherwise, and precise.
export const BRITISH = new RegExp('\\b(?:' + [
  '(?:colour|behaviour|favour|honour|neighbour|labour|flavour|humour|harbour|armour|endeavour|rumour|vapour)\\w*',
  '(?:recogni|organi|reali|normali|itali[c]i|summari|prioriti|apologi|emphasi|minimi|maximi|optimi|seriali|initiali|customi|finali|standardi|visuali|categori|characteri|memori|utili|authori|synchroni|saniti|locali|speciali|capitali|centrali|generali|symboli|tokeni)s(?:e|ed|es|ing|ation|ations|er|ers)',
  'centre[sd]?', 'licence[sd]?', 'catalogue[sd]?', 'analys(?:e|ed|es|ing)',
  'cancell(?:ed|ing)', 'travell(?:ed|ing|er|ers)', 'labell(?:ed|ing)', 'modell(?:ed|ing)',
  'signall(?:ed|ing)', 'totall(?:ed|ing)', 'grey(?:s|ed|ish)?', 'lightgrey',
  'whilst', 'amongst', 'programme[sd]?', 'judgement', 'fulfil', 'fulfilment', 'enrol', 'enrolment',
  'artefacts?', 'defence', 'offence', 'towards', 'afterwards',
].join('|') + ')\\b', 'i');

// The floor for comment density in a logic file. Prose files carry their
// explanation in the prose itself, and test names are already sentences, so
// neither is measured.
export const COMMENT_DENSITY_FLOOR = 0.08;

export function bannedPattern() {
  return new RegExp(`\\b(?:${BANNED.join('|')})[a-z]*\\b`, 'i');
}
