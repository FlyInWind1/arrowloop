// Appearance is the set of looks the user owns: what shape the corners take,
// how much it moves, how much room a row takes, and what colour it uses for
// activity, either one accent or a palette handed out by position. All of it is
// applied to the document root, so every component picks it up through the
// tokens it already reads.
//
// It has no framework dependency; the React and Vue packages wrap it.

import { accentHovers, accentInks, accentRaised, contrastOn, raisedCss, validHex as valid } from './contrast.ts';
import { warnDeprecatedAfterLoad } from './deprecated.ts';
import { applyGlyphs, DEFAULT_GLYPHS } from './glyphStyle.ts';
import { glyphCss, inkCss } from './oklab.ts';
import { storageKey } from './storage.ts';
import { applyOled, storedOled } from './theme.ts';

// Also reachable through the @glimstone/core/appearance subpath.
export { contrastOn };

/**
 * The corner shapes. Like the motion levels these strings are a wire format:
 * they go into `data-shape`, the stylesheet and storage, and what the user
 * reads comes from the translation table.
 *
 * `leaf` is a real shape (see `data-shape='leaf'` in tokens.css) that no picker
 * offers; `leafTap` reveals it.
 */
export type Shape = 'round' | 'soft' | 'square' | 'leaf';

/** The shapes a picker shows. */
export const SHAPES: Shape[] = ['round', 'soft', 'square'];

/**
 * The shapes a stored value may hold. Validate against this and populate a
 * picker from SHAPES, or a found leaf forgets itself on reload.
 */
export const SHAPES_STORED: Shape[] = [...SHAPES, 'leaf'];

/** Only reaches somebody with no stored shape; a stored choice stays. */
export const DEFAULT_SHAPE: Shape = 'soft';

/**
 * The built-in accent, shared by every adopting app so the family opens in one
 * colour. Empty in settings means this.
 */
export const DEFAULT_ACCENT = '#FCC419';

/**
 * The accent presets, the same eight in the same order in every adopting app,
 * so "Blue" in one app is the same blue in the next. The picker allows any
 * colour; this list is a shortcut. The last three come from the rainbow palette
 * so both rows draw on one family.
 */
export const ACCENTS: { name: string; hex: string }[] = [
  { name: 'Sunflower', hex: '#FCC419' },
  { name: 'Blue', hex: '#1D99F3' },
  { name: 'Green', hex: '#6FDC8C' },
  { name: 'Red', hex: '#FF8389' },
  { name: 'Purple', hex: '#BE95FF' },
  { name: 'Orange', hex: '#FF832B' },
  { name: 'Teal', hex: '#3DDBD9' },
  { name: 'Magenta', hex: '#FF7EB6' },
];

/**
 * The default palette: a full turn of the wheel in the same register as the
 * accent presets. The length is fixed, because colours are handed out by
 * position and a longer palette would recolour every existing row.
 */
export const RAINBOW: string[] = [
  '#FF8389', // red 30
  '#FF832B', // orange 40
  '#FCC419', // sunflower, the default accent, so one row always matches it
  '#6FDC8C', // green 30
  '#3DDBD9', // teal 30
  '#1D99F3', // blue
  '#BE95FF', // purple 30
  '#FF7EB6', // magenta 30
];

export interface RainbowState {
  on: boolean;
  /** Rest neutral, colour on hover, keep the colour on the active item. */
  reactive: boolean;
  /** Offset the palette by seed, so a run does not always start on crimson. */
  rotate: boolean;
  seed: number;
  palette: string[];
}

export const RAINBOW_OFF: RainbowState = {
  on: false,
  reactive: false,
  rotate: false,
  seed: 0,
  palette: RAINBOW,
};

/** Sets the attribute the radius tokens key off. */
export function applyShape(shape: Shape | string | undefined): void {
  const s = SHAPES_STORED.includes(shape as Shape) ? (shape as Shape) : DEFAULT_SHAPE;
  document.documentElement.setAttribute('data-shape', s);
}

/** How many taps on `square`, once it is chosen, reveal the leaf. */
export const LEAF_TAPS = 5;

/**
 * The gesture that reveals the leaf, the storm's gesture on the shape picker:
 * with the shape at `square`, tap `square` five more times. Tapping another
 * shape resets the count. As with the storm, keep `found` and the count in the
 * state of the screen that found it, never in storage.
 *
 * Returns the shape to switch to, or undefined when the tap was not the fifth.
 */
export function leafTap(state: { taps: number }, tapped: string, current: string): Shape | undefined {
  if (tapped !== 'square' || current !== 'square') {
    state.taps = 0;
    return undefined;
  }
  state.taps += 1;
  if (state.taps < LEAF_TAPS) return undefined;
  state.taps = 0;
  return 'leaf';
}

/**
 * The motion levels, quietest first. The tokens in tokens.css key off
 * `data-motion` on the root.
 *
 * These strings go into the attribute, the stylesheet selectors and storage, so
 * renaming one makes a saved value fail validation and fall back to
 * DEFAULT_MOTION. What the user reads comes from the translation table.
 *
 * `storm` is a real level (see `data-motion='storm'` in tokens.css) that no
 * picker offers; `stormTap` reveals it.
 */
export type Motion = 'off' | 'subtle' | 'wild' | 'storm';

/** The levels a picker shows. */
export const MOTION_LEVELS: Motion[] = ['off', 'subtle', 'wild'];

/**
 * The levels a stored value may hold. Validate against this and populate a
 * picker from MOTION_LEVELS, or a found storm forgets itself on reload.
 */
export const MOTION_STORED: Motion[] = [...MOTION_LEVELS, 'storm'];

/**
 * The default is the middle level, because the top one is a statement rather
 * than polish. A changed default does not reach a stored choice, so an app that
 * shipped another default needs a migration for any stored spelling that meant
 * the top level.
 */
export const DEFAULT_MOTION: Motion = 'subtle';

/** Sets the attribute the motion tokens key off. */
export function applyMotion(motion: Motion | string | undefined): void {
  // A storm somebody found must survive a reload, so the stored set is checked.
  const m: Motion = MOTION_STORED.includes(motion as Motion) ? (motion as Motion) : DEFAULT_MOTION;
  document.documentElement.setAttribute('data-motion', m);
}

/**
 * How much room a row of a list or a table takes. The strings go into
 * `data-density` and storage like the other axes; the stylesheet reads them
 * through --row-h, --row-gap, --row-pad and --cell-pad-block.
 */
export type Density = 'compact' | 'normal' | 'airy';

/** The densities a picker shows, tightest first. */
export const DENSITIES: Density[] = ['compact', 'normal', 'airy'];

export const DEFAULT_DENSITY: Density = 'normal';

/** Sets the attribute the row tokens key off. */
export function applyDensity(density: Density | string | undefined): void {
  const d: Density = DENSITIES.includes(density as Density) ? (density as Density) : DEFAULT_DENSITY;
  document.documentElement.setAttribute('data-density', d);
}

/**
 * How light falls on the stone. `edge` draws a light top edge on every raised
 * surface, `glow` also lets the accent fill and the switches catch light from
 * above, and `off` leaves the plain shadows. The strings go into `data-light`
 * and storage like the other axes.
 *
 * `stone` is glow with a fine grain over the page, a real level that no picker
 * offers; `stoneTap` reveals it.
 */
export type Light = 'off' | 'edge' | 'glow' | 'stone';

/** The levels a picker shows. */
export const LIGHT_LEVELS: Light[] = ['off', 'edge', 'glow'];

/** The levels a stored value may hold, so a found stone survives a reload. */
export const LIGHT_STORED: Light[] = [...LIGHT_LEVELS, 'stone'];

export const DEFAULT_LIGHT: Light = 'edge';

/** Sets the attribute the light tokens key off. */
export function applyLight(light: Light | string | undefined): void {
  const l: Light = LIGHT_STORED.includes(light as Light) ? (light as Light) : DEFAULT_LIGHT;
  document.documentElement.setAttribute('data-light', l);
}

/**
 * Whether what lies on a card is drawn as surfaces of its own. With `cards` a
 * settings area lists its pages as a column of tiles the person can reorder,
 * and a sub-card is a filled group with its title in a notch; with `flat` the
 * pages are a light list in titled groups and a sub-card lies on its card.
 * The strings go into `data-layout` and storage like the other axes.
 */
export type Layout = 'cards' | 'flat';

export const LAYOUTS: Layout[] = ['cards', 'flat'];

/** Cards, because a filled group tells one set of settings from the next at a glance. */
export const DEFAULT_LAYOUT: Layout = 'cards';

/** Sets the attribute the layout rules key off. */
export function applyLayout(layout: Layout | string | undefined): void {
  const l: Layout = LAYOUTS.includes(layout as Layout) ? (layout as Layout) : DEFAULT_LAYOUT;
  document.documentElement.setAttribute('data-layout', l);
}

/**
 * How far the stone leans toward the ground tone: `neutral` leaves it grey,
 * `soft` is the usual lean and `strong` triples it. The strings go into
 * `data-tone` and storage like the other axes.
 */
export type ToneStrength = 'neutral' | 'soft' | 'strong';

export const TONE_STRENGTHS: ToneStrength[] = ['neutral', 'soft', 'strong'];

/** Soft, so a page warms or cools with its colour without looking coloured. */
export const DEFAULT_TONE_STRENGTH: ToneStrength = 'soft';

/** Sets the attribute the stone's strength keys off. */
export function applyToneStrength(strength: ToneStrength | string | undefined): void {
  const s: ToneStrength = TONE_STRENGTHS.includes(strength as ToneStrength) ? (strength as ToneStrength) : DEFAULT_TONE_STRENGTH;
  document.documentElement.setAttribute('data-tone', s);
}

/**
 * Gives the stone a hue of its own. Without one, or with anything but a hex
 * colour, it follows the accent.
 */
export function applyTone(tone: string | undefined): void {
  const style = document.documentElement.style;
  if (valid(tone)) style.setProperty('--tone', tone);
  else style.removeProperty('--tone');
}

/** How many taps on `glow`, once it is chosen, reveal the stone. */
export const STONE_TAPS = 5;

/**
 * The gesture that reveals the stone, the storm's gesture on the light picker:
 * with the light at `glow`, tap `glow` five more times. Keep the count in the
 * state of the screen that found it, never in storage.
 *
 * Returns the level to switch to, or undefined when the tap was not the fifth.
 */
export function stoneTap(state: { taps: number }, tapped: string, current: string): Light | undefined {
  if (tapped !== 'glow' || current !== 'glow') {
    state.taps = 0;
    return undefined;
  }
  state.taps += 1;
  if (state.taps < STONE_TAPS) return undefined;
  state.taps = 0;
  return 'stone';
}

/** How many taps on `wild`, once it is chosen, reveal the storm. */
export const STORM_TAPS = 5;

/**
 * The gesture that reveals the storm: with motion at `wild`, tap `wild` five
 * more times. Tapping any other level resets the count, since five taps on
 * "off" mean somebody is annoyed rather than curious.
 *
 * An easter egg that changes behaviour must be switchable off and must not
 * become a permanent settings entry. So the storm is offered while it is chosen,
 * and otherwise only while the screen that found it stays open: keep `found`
 * and the count in that screen's state, never in storage.
 *
 * Returns the level to switch to, or undefined when the tap was not the fifth.
 */
export function stormTap(state: { taps: number }, tapped: string, current: string): Motion | undefined {
  if (tapped !== 'wild' || current !== 'wild') {
    state.taps = 0;
    return undefined;
  }
  state.taps += 1;
  if (state.taps < STORM_TAPS) return undefined;
  state.taps = 0;
  return 'storm';
}

/*
 * The storm is the one level that outranks the operating system's reduced
 * motion setting. Somebody with reduced motion never chose `off`, `subtle` or
 * `wild`; they got whatever the app booted at, so those levels live inside
 * `@media (prefers-reduced-motion: no-preference)`. Five taps on a chosen option
 * are a deliberate request, so tokens.css exempts the storm inside the (reduce)
 * block, where the gentler substitutes live, and restores the full animation
 * there; exempting it without restoring would leave it with none, or invisible
 * where the resting state is `opacity: 0`. The exemption stops at infinite
 * animations: `.glim-live`'s pulse keeps its stop at every level.
 */

/**
 * The accent mode that takes its colour from the device: Material You on
 * Android, the desktop's accent colour, or the browser's `AccentColor`. It is
 * stored as this word, never as the colour, so a synced setting does not carry
 * one device's wallpaper to the next.
 */
export const SYSTEM_ACCENT = 'system';

/**
 * The colour an accent setting stands for: a hex as it is, the system mode as
 * the colour the source reported, and undefined for the default, which is also
 * what the system mode gives on a device without a source.
 */
export function resolveAccent(accent: string | undefined, system: string | undefined): string | undefined {
  if (accent === SYSTEM_ACCENT) return valid(system) ? system : undefined;
  return valid(accent) ? accent : undefined;
}

let accentSetting: string | undefined;
let systemColour: string | undefined;
const systemListeners = new Set<() => void>();

/**
 * Overrides the accent tokens with a hex or SYSTEM_ACCENT, or clears the
 * override so the theme's gold comes back. The ink on the fill is computed, so
 * a light accent never gets white text.
 *
 * `--accent-ink`, `--accent-glyph` and `--accent-hover` are derived in
 * tokens.css, so they also follow a later light or dark switch. Where the ink's
 * OKLab step would fall short of 4.5:1 on a ramp, the ramp's ink is set here
 * instead, as `--accent-ink-light` or `--accent-ink-dark`, and the same goes for
 * a hover the ink would not read on (`--accent-hover-light`, `-dark`) and for a
 * quiet button's fill that would sit within a hair of `--hover-raised`
 * (`--accent-raised-light`, `-dark`).
 */
export function applyAccent(accent: string | undefined): void {
  accentSetting = accent;
  paintAccent(resolveAccent(accent, systemColour));
}

function paintAccent(hex: string | undefined): void {
  const root = document.documentElement.style;
  const inks = valid(hex) ? accentInks(hex) : { light: undefined, dark: undefined };
  for (const [ramp, ink] of Object.entries(inks)) {
    if (ink) root.setProperty(`--accent-ink-${ramp}`, ink);
    else root.removeProperty(`--accent-ink-${ramp}`);
  }
  // The stylesheet's gold needs its hover and its raised fill worked out too:
  // the hover barely moves on the dark ramp, the fill barely leaves
  // --hover-raised on the light one.
  const accent = valid(hex) ? hex : DEFAULT_ACCENT;
  for (const [name, steps] of [['hover', accentHovers(accent)], ['raised', accentRaised(accent)]] as const) {
    for (const [ramp, step] of Object.entries(steps)) {
      if (step) root.setProperty(`--accent-${name}-${ramp}`, step);
      else root.removeProperty(`--accent-${name}-${ramp}`);
    }
  }
  if (!valid(hex)) {
    root.removeProperty('--accent');
    root.removeProperty('--accent-contrast');
    root.removeProperty('--accent-soft');
    return;
  }
  const n = parseInt(hex.slice(1), 16);
  root.setProperty('--accent', hex);
  root.setProperty('--accent-contrast', contrastOn(hex));
  root.setProperty('--accent-soft', `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 0.14)`);
}

/**
 * Feeds the colour the device reports, or undefined where it has none, and
 * repaints when the accent is in the system mode. Call it again whenever the
 * source changes; `watchBrowserAccent(setSystemAccent)` does that for the
 * browser.
 *
 * The colour is remembered on this device alone, so the first frame after a
 * reload is already in it.
 */
export function setSystemAccent(hex: string | undefined): void {
  const next = valid(hex) ? hex : undefined;
  if (next === systemColour) return;
  systemColour = next;
  try {
    if (next) localStorage.setItem(storageKey('system-accent'), next);
    else localStorage.removeItem(storageKey('system-accent'));
  } catch {
    // Without storage the default shows until the source answers.
  }
  if (accentSetting === SYSTEM_ACCENT) paintAccent(next);
  for (const fn of systemListeners) fn();
}

/** The device's colour, or undefined where there is none, so the wand swatch stays hidden. */
export function systemAccent(): string | undefined {
  return systemColour;
}

export function subscribeSystemAccent(fn: () => void): () => void {
  systemListeners.add(fn);
  return () => systemListeners.delete(fn);
}

// The rainbow state belongs to the document, not a component: the sidebar and a
// list far away in the tree must agree on which colour position three is, so
// readers subscribe.
let state: RainbowState = RAINBOW_OFF;
const listeners = new Set<() => void>();

/** The current snapshot, with a stable identity between changes. */
export function rainbowState(): RainbowState {
  return state;
}

export function subscribeRainbow(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Stores the new state, mirrors it onto the document root and wakes the
 * readers. The `--rb-N`, `--rb-ink-N` and `--rb-raised-N` properties are set
 * even when the mode is off, because hueVars() points every hued element at
 * them; the `data-rainbow` attribute is what turns the look on.
 */
export function applyRainbow(next: Partial<RainbowState> | undefined): void {
  const merged: RainbowState = { ...RAINBOW_OFF, ...next };
  merged.palette = usablePalette(merged.palette);
  merged.seed = Number.isFinite(merged.seed) ? Math.abs(Math.trunc(merged.seed)) % RAINBOW.length : 0;
  state = merged;

  const root = document.documentElement;
  for (let i = 0; i < RAINBOW.length; i++) {
    root.style.setProperty(`--rb-${i}`, rainbowAt(i));
    root.style.setProperty(`--rb-ink-${i}`, contrastOn(rainbowAt(i)));
    root.style.setProperty(`--rb-raised-${i}`, raisedCss(rainbowAt(i)));
  }
  if (!merged.on) root.removeAttribute('data-rainbow');
  else root.setAttribute('data-rainbow', merged.reactive ? 'reactive' : 'on');

  for (const fn of listeners) fn();
}

/**
 * The colour at a position, rotation applied. It answers even when the mode is
 * off, because a settings page shows the palette it edits.
 */
export function rainbowAt(i: number): string {
  const p = state.palette;
  const off = state.rotate ? state.seed : 0;
  const n = ((Math.trunc(i) % p.length) + p.length) % p.length;
  const color = p[(n + off) % p.length];
  if (color === undefined) {
    // usablePalette never leaves the palette empty; this narrows the type.
    throw new Error('rainbowAt: palette is empty');
  }
  return color;
}

// The buttons that carry rule 40's tint, whatever else an app's own buttons wear.
const TINTED = '.glim-btn-neutral, .glim-btn-subtle, .glim-btn-bare';

/**
 * Gives a button the palette position of its place among the page's buttons,
 * so under rainbow two buttons side by side light up in different colours.
 * Call it when the pointer or the keyboard reaches the button: the order
 * changes with the page, and only the hover and focus look read the tint.
 */
export function takePageHue(el: HTMLElement): void {
  if (!state.on) {
    el.style.removeProperty('--btn-tint');
    return;
  }
  const i = Array.prototype.indexOf.call(document.querySelectorAll(TINTED), el);
  const n = ((i % RAINBOW.length) + RAINBOW.length) % RAINBOW.length;
  el.style.setProperty('--btn-tint', glyphCss(`var(--rb-${n})`));
}

/**
 * The colour an item should use, or undefined when the mode is off. Undefined
 * rather than the accent keeps the accent in CSS, where a theme change reaches
 * it.
 */
export function rainbowColor(i: number): string | undefined {
  return state.on ? rainbowAt(i) : undefined;
}

/**
 * The inline custom properties an element at palette position `i` sets on
 * itself. The `.glim-hue` rules in tokens.css decide whether the hue shows at
 * rest or on hover, so a component names its position and never the mode.
 *
 * They point at the root's `--rb-*` properties rather than holding a colour,
 * so a palette or rotation change lands on the root alone, and disco can walk
 * the colours there without re-rendering a single component.
 *
 * The class and these properties travel together: `.glim-hue` with no
 * `--item-hue` under it resolves the accent to nothing.
 */
export function hueVars(i: number): Record<string, string> {
  const n = ((Math.trunc(i) % RAINBOW.length) + RAINBOW.length) % RAINBOW.length;
  const hue = `var(--rb-${n})`;
  return {
    '--item-hue': hue,
    '--item-hue-ink': `var(--rb-ink-${n})`,
    '--item-hue-soft': `color-mix(in srgb, ${hue} 22%, transparent)`,
    // The wash covers a whole row, so it sits below the soft tint. Below 16%
    // people could not tell the rows apart from the ground.
    '--item-hue-wash': `color-mix(in srgb, ${hue} 16%, transparent)`,
    // A small circular badge has no neighbouring rows to repeat its colour and
    // reads as grey at the wash's 16%, so it gets its own tier.
    '--item-hue-badge': `color-mix(in srgb, ${hue} 50%, transparent)`,
    '--item-hue-glyph': glyphCss(hue),
    // The hue on the accent's ink steps, so a gold ring never sits around a
    // teal tab.
    '--item-hue-ring': inkCss(hue),
    // A quiet button's fill under the pointer on a lit row, the hue itself on a
    // root that sets only --rb-N.
    '--item-hue-raised': `var(--rb-raised-${n}, ${hue})`,
  };
}

/**
 * Maps a server's flat fields onto the state this module keeps. The parameter
 * is structural so this file can be copied into an app unchanged.
 */
export function rainbowFromSettings(s: {
  rainbow?: boolean;
  rainbowReactive?: boolean;
  rainbowRotate?: boolean;
  rainbowSeed?: number;
  rainbowPalette?: string[] | null;
}): RainbowState {
  return {
    on: !!s.rainbow,
    reactive: !!s.rainbowReactive,
    rotate: !!s.rainbowRotate,
    seed: s.rainbowSeed ?? 0,
    palette: usablePalette(s.rainbowPalette ?? undefined),
  };
}

/** A palette is taken only in full, matching the rule on the server. */
function usablePalette(p: string[] | undefined): string[] {
  if (!p || p.length !== RAINBOW.length || !p.every(valid)) return RAINBOW;
  return p;
}

// Appearance is mirrored into localStorage only so the first paint after a
// reload is right; wherever settings live stays the source of truth.

interface Cached {
  shape?: string;
  accent?: string;
  rainbow?: RainbowState;
  density?: string;
  light?: string;
  glyphs?: string;
  layout?: string;
  tone?: string;
  toneStrength?: string;
}

/** `accent` is the setting, so the system mode is cached as SYSTEM_ACCENT. */
export function cacheAppearance(
  shape: string,
  accent: string,
  rainbow?: RainbowState,
  density?: string,
  light?: string,
  glyphs?: string,
  layout?: string,
  tone?: string,
  toneStrength?: string,
): void {
  try {
    // The conditional spreads omit a key under exactOptionalPropertyTypes
    // instead of storing it as undefined.
    const payload: Cached = {
      shape,
      accent,
      ...(rainbow !== undefined ? { rainbow } : {}),
      ...(density !== undefined ? { density } : {}),
      ...(light !== undefined ? { light } : {}),
      ...(glyphs !== undefined ? { glyphs } : {}),
      ...(layout !== undefined ? { layout } : {}),
      ...(tone !== undefined ? { tone } : {}),
      ...(toneStrength !== undefined ? { toneStrength } : {}),
    };
    localStorage.setItem(storageKey('appearance'), JSON.stringify(payload));
  } catch {
    // With storage disabled the default look flashes once per load.
  }
}

/**
 * Applied at boot, before the app renders anything. Every app calls it at its
 * root, so it also has the page look for deprecated names once it has loaded.
 */
export function applyCachedAppearance(): void {
  warnDeprecatedAfterLoad();
  applyOled(storedOled());
  try {
    const system = localStorage.getItem(storageKey('system-accent')) ?? undefined;
    if (valid(system)) systemColour = system;
    const raw = localStorage.getItem(storageKey('appearance'));
    if (!raw) {
      applyShape(DEFAULT_SHAPE);
      applyDensity(DEFAULT_DENSITY);
      applyLight(DEFAULT_LIGHT);
      applyGlyphs(DEFAULT_GLYPHS);
      applyLayout(DEFAULT_LAYOUT);
      applyToneStrength(DEFAULT_TONE_STRENGTH);
      applyTone(undefined);
      applyAccent(undefined);
      applyRainbow(undefined);
      return;
    }
    const { shape, accent, rainbow, density, light, glyphs, layout, tone, toneStrength } = JSON.parse(raw) as Cached;
    applyShape(shape);
    applyDensity(density);
    applyLight(light);
    applyGlyphs(glyphs);
    applyLayout(layout);
    applyToneStrength(toneStrength);
    applyTone(tone);
    applyAccent(accent);
    applyRainbow(rainbow);
  } catch {
    applyShape(DEFAULT_SHAPE);
    applyDensity(DEFAULT_DENSITY);
    applyLight(DEFAULT_LIGHT);
    applyGlyphs(DEFAULT_GLYPHS);
    applyLayout(DEFAULT_LAYOUT);
    applyToneStrength(DEFAULT_TONE_STRENGTH);
    applyTone(undefined);
    applyRainbow(undefined);
  }
}
