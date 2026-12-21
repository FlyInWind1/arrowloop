// The label engine: how much of a control's identity is shown, its text, its
// glyph, or both. Like the shape and motion engines it turns one setting into
// attributes on the document root, and components pick the answer up from CSS.
//
// It has no framework dependency; the React and Vue packages wrap it.

import { storageKey } from './storage.ts';

/**
 * The four modes.
 *
 * 'text'      label only, no glyph.
 * 'textGlyph' glyph beside the label, the default and the look an app has
 *             before the setting exists.
 * 'glyph'     glyph only. The label stays as the accessible name and the hover
 *             bubble.
 * 'reactive'  glyph only at rest, the words returning on hover and focus.
 *
 * 'reactive' moves nothing on the page because every control already reserves
 * its label's width through the width stages below. Without the stages it
 * would reflow the interface under the pointer.
 */
export type LabelMode = 'text' | 'textGlyph' | 'glyph' | 'reactive';

export const LABEL_MODES: LabelMode[] = ['text', 'textGlyph', 'glyph', 'reactive'];

/**
 * Whether a mode hides the label from view. Both hiding modes keep the
 * accessible name and the hover bubble. Call sites use this rather than
 * comparing against 'glyph', so a new hiding mode is added in one place.
 */
export function hidesLabel(mode: LabelMode): boolean {
  return mode === 'glyph' || mode === 'reactive';
}

/**
 * The surfaces that each carry their own mode. A rail reduced to glyphs is a
 * layout decision, a button reduced to glyphs only a density preference, so one
 * switch for both would force a question the user never asked.
 *
 * 'buttons':   action buttons throughout the app.
 * 'sidebar':   the navigation rail.
 * 'tabs':      tab strips inside pages.
 *
 * A phone's bottom bar has no axis: it always shows its glyphs alone.
 */
export type ControlAxis = 'buttons' | 'sidebar' | 'tabs';

export const CONTROL_AXES: ControlAxis[] = ['buttons', 'sidebar', 'tabs'];

const ATTRIBUTE: Record<ControlAxis, string> = {
  buttons: 'data-labels-buttons',
  sidebar: 'data-labels-sidebar',
  tabs: 'data-labels-tabs',
};

/** The default for every axis, so adding the setting changes no interface. */
export const DEFAULT_LABEL_MODE: LabelMode = 'textGlyph';

function isLabelMode(v: unknown): v is LabelMode {
  return typeof v === 'string' && (LABEL_MODES as string[]).includes(v);
}

/** The stored preference for one axis, defaulting when unset or corrupt. */
export function getLabelMode(axis: ControlAxis): LabelMode {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(storageKey(`labels-${axis}`));
  } catch {
    // Private windows and blocked site data throw here instead of returning null.
  }
  return isLabelMode(stored) ? stored : DEFAULT_LABEL_MODE;
}

/**
 * Sets the attribute the stylesheet keys off, validating first, so a caller
 * can pass an unvalidated value straight out of storage.
 */
export function applyLabelMode(axis: ControlAxis, mode: LabelMode | string | undefined): void {
  document.documentElement.setAttribute(
    ATTRIBUTE[axis],
    isLabelMode(mode) ? mode : DEFAULT_LABEL_MODE,
  );
}

/** Persists the choice and applies it at once. */
export function setLabelMode(axis: ControlAxis, mode: LabelMode): void {
  try {
    localStorage.setItem(storageKey(`labels-${axis}`), mode);
  } catch {
    // The choice still applies for this session.
  }
  applyLabelMode(axis, mode);
}

/**
 * Call at boot from the app root, before first render, or a reload in a
 * non-default mode opens in `textGlyph` and snaps over.
 */
export function applyStoredLabelModes(): void {
  for (const axis of CONTROL_AXES) applyLabelMode(axis, getLabelMode(axis));
}

const LABEL_MODE_CHANGED = 'bv:label-mode-changed';

/** Announce that a label mode changed, so every mounted control re-reads it. */
export function labelModeChanged(): void {
  window.dispatchEvent(new Event(LABEL_MODE_CHANGED));
}

/**
 * Calls `fn` whenever a label mode may have changed, here or in another tab of
 * the same app, and returns the unsubscribe. The mode is set in one place and
 * read by every button, nav row and tab strip at once, so an event keeps them
 * in step without a reload; two tabs with different chrome would read as a bug.
 */
export function subscribeLabelMode(fn: () => void): () => void {
  window.addEventListener(LABEL_MODE_CHANGED, fn);
  window.addEventListener('storage', fn);
  return () => {
    window.removeEventListener(LABEL_MODE_CHANGED, fn);
    window.removeEventListener('storage', fn);
  };
}

// Width stages. A control keeps the same width in all four modes so switching
// never reflows the page, which means the width comes from the label, present
// in every mode at least as the accessible name. A stage is a pure function of
// the label, known before first paint, so no control has to measure itself.
//
// The current language decides the stage: a label can grow 3.4 times across
// locales ("Clear" is "Kijelölés törlése" in Hungarian), and one global stage
// would make every English interface pay for the longest translation.

export type WidthStage = 'xs' | 'sm' | 'md' | 'lg';

export const WIDTH_STAGES: WidthStage[] = ['xs', 'sm', 'md', 'lg'];

/**
 * Upper bounds in visual units, where a CJK or fullwidth character counts as
 * two. They come from one app's 80 button labels across 42 locales; an app with
 * a very different vocabulary should derive its own.
 */
export const STAGE_MAX: [WidthStage, number][] = [
  ['xs', 10],
  ['sm', 16],
  ['md', 26],
  ['lg', Infinity],
];

/**
 * Visual width of a label: CJK and other fullwidth characters count double,
 * since they occupy roughly two Latin character cells.
 */
export function labelWidth(label: string): number {
  let total = 0;
  for (const ch of label) {
    const code = ch.codePointAt(0) ?? 0;
    const fullwidth =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6);
    total += fullwidth ? 2 : 1;
  }
  return total;
}

// A glyph and its gap take about five units beside the words. A control that
// can show a glyph counts them in every mode, so turning the glyph on or off
// never moves it.
const GLYPH_CHROME = '     ';

/** The stage a label belongs to, with room for a glyph where the control has one. */
export function widthStage(label: string, glyph = false): WidthStage {
  const w = labelWidth(glyph ? label + GLYPH_CHROME : label);
  for (const [stage, max] of STAGE_MAX) {
    if (w <= max) return stage;
  }
  return 'lg';
}

// The glyph, its gap and the control's padding come to about eight units. A
// derived stage is only a floor, but groupStage applies an exact width, so a
// label at the top of `md` would otherwise render wider than `md`. Blanks keep
// the padding in the same arithmetic as the label.
const GROUP_CHROME = '        ';

/**
 * The stage a set of labels shares: the one the longest of them needs. Two
 * controls rendered by different components, such as two buttons in one card,
 * each compute it from the same labels and agree in every language without a
 * prop between them.
 */
export function groupStage(labels: string[]): WidthStage {
  let widest: WidthStage = 'xs';
  for (const label of labels) {
    const stage = widthStage(label + GROUP_CHROME);
    if (WIDTH_STAGES.indexOf(stage) > WIDTH_STAGES.indexOf(widest)) widest = stage;
  }
  return widest;
}

// The stylesheet's side of the contract:
//
//   --btn-w-xs / --btn-w-sm / --btn-w-md / --btn-w-lg
//       min-width floors for a derived stage, exact widths for a group stage.
//
//   --reactive-chars
//       set inline per control from `labelWidth(label)`, read by the reveal
//       rule as `max-width: calc(var(--reactive-chars) * 0.62em + <padding>)`.
//       `ch` measures the "0" glyph, narrower than the average letter, so a
//       `ch` cap clips long labels.
//
// A control in a hiding mode sets `gap: 0`, because a zero-width label is still
// a flex item and the gap would push the glyph off-centre.
