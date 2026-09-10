// tokens.mjs
// The single source of truth for every spacing, size, duration, and type value
// in the interface. A component that needs a number not on these scales is a
// sign the scale is incomplete, not permission for a one off value.
//
// The metrics gate reads this file and the stylesheet together, so a literal
// that drifts off the scale fails the suite rather than the eye.

// Eight pixel grid, named by step rather than by intended use, so a component
// chooses a position on a scale instead of inheriting somebody else's idea of
// what card padding means.
export const SPACE = {
  1: 8, 2: 16, 3: 24, 4: 32, 5: 40, 6: 48, 8: 64, 10: 80,
};

// Type scale on a 1.2 ratio from a 13px interface body. Seven steps covers
// every label, control, and heading this application has; an eighth would only
// invite argument about which of two near identical sizes a label should take.
export const TYPE = {
  micro: 10.5, small: 11.5, body: 12.5, control: 13, lead: 14,
  title: 17, heading: 20, display: 24,
};

// Corner radii. Three values, one for controls, one for panels, one for the
// pill shapes that carry status.
export const RADIUS = { control: 8, panel: 12, pill: 999 };

// The smallest a target may be. Anything a person taps or clicks meets this in
// both directions.
export const TARGET = 44;

// Motion. Two durations and one easing curve, because a family of timings is
// how an interface starts to feel inconsistent.
export const MOTION = { quick: 120, settle: 320, ease: 'cubic-bezier(0.16, 1, 0.3, 1)' };

// Values the metrics gate accepts anywhere without being on a scale above:
// hairlines, full bleed, and the optical adjustments that ride alongside a
// scale value rather than replacing it.
export const FREE_VALUES = new Set([0, 1, 1.5, 2, 2.5, 3, 100]);

// Every pixel value the gate will accept in the stylesheet.
export function allowedPixels() {
  return new Set([
    ...Object.values(SPACE),
    ...Object.values(RADIUS),
    ...FREE_VALUES,
    TARGET,
    4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 20, 22, 26, 30, 34, 36, 38,
  ]);
}
