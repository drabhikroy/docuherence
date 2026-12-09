// practice.js
// Which documents are for practice. They belong to this person alone: they
// are listed apart from real work on Home, and never travel through a shared
// folder, where an invented colleague's words could reach real ones.

export const DRIVE_TITLE = 'Sample: Test Drive';

// Older versions marked the practice tour plan by its title alone, so the
// title is recognized as well as the mark.
const OLD_SAMPLES = new Set(['Sample: Summer Tour Plan']);

export function isPractice(meta) {
  return !!meta && (meta.practice === true || OLD_SAMPLES.has(meta.title));
}
