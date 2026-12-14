// GlimStone's design tokens for React Native. The values are copied from
// web/src/tokens.css, which are CSS custom properties; the accent presets and
// the rainbow are plain data and imported directly.

import { I18nManager } from "react-native";

import { DEFAULT_SHAPE, DEFAULT_TONE_STRENGTH, type Shape, type ToneStrength } from "../../web/src/lib/appearance";
import { accentInks } from "../../web/src/lib/contrast";
import { darkenTo, INK_LIGHTNESS, lightenTo, stoneOf } from "../../web/src/lib/oklab";
import { DEEP_FIELD, FLAT_SURFACE2, HOVER_CHROMA, RAMPS, stoneStep, type Ramp, type Step } from "./stone";

export { ACCENTS, DEFAULT_ACCENT, RAINBOW, SYSTEM_ACCENT, contrastOn, rainbowAt, resolveAccent } from "../../web/src/lib/appearance";

export type Scheme = "dark" | "light";

export interface Palette {
  background: string;
  surface: string;
  surface2: string;
  surface3: string;
  hover: string;
  border: string;
  text: string;
  textSub: string;
  textMuted: string;
  /** Each status has an ink for text on the page and a solid for fills; on
   *  the light theme the ink is darker. */
  infoInk: string;
  infoSolid: string;
  okInk: string;
  okSolid: string;
  failInk: string;
  failSolid: string;
  warnInk: string;
  warnSolid: string;
  neutralInk: string;
  neutralSolid: string;
  /** The dimming behind a floating window, GlimStone's `--glim-scrim`. A phone
   *  has no backdrop blur, so this carries the whole separation. */
  scrim: string;
  /** The quiet wash a resting tile takes on the ground, GlimStone's `--tile-rest`. */
  tileRest: string;
  /** A text field's ground. */
  field: string;
}

/** The state colours of tokens.css as hex, which keep their hue whatever the accent. */
const STATES: Record<Scheme, Omit<Palette, keyof Ramp | "scrim" | "tileRest" | "field">> = {
  dark: {
    infoInk: "#FCC419",
    infoSolid: "#FCC419",
    okInk: "#78d694",
    okSolid: "#78d694",
    failInk: "#fb9795",
    failSolid: "#f68482",
    warnInk: "#ffa15c",
    warnSolid: "#fb9d59",
    neutralInk: "#a8a8a8",
    neutralSolid: "#8d8d8d",
  },
  light: {
    infoInk: "#7c5e07",
    infoSolid: "#A87D00",
    okInk: "#0a6231",
    okSolid: "#1a763f",
    failInk: "#a21921",
    failSolid: "#be2e31",
    warnInk: "#8a4000",
    warnSolid: "#b2580b",
    neutralInk: "#636363",
    neutralSolid: "#8d8d8d",
  },
};

/**
 * The palette on the stone of the ground tone, which is `accent` until `tone`
 * is set: each step takes a faint share of the tone's hue, as much as
 * `strength` allows, so a saturated tone warms or cools the ground and a grey
 * one leaves it grey, as the browser draws it. The hover stays with the accent.
 *
 * `flat` is the palette inside a card without cards, which lies on the
 * ground: surface2 takes its step there, and a field the deeper wash on the
 * ground rather than surface2.
 */
export function paletteFor(
  kind: Scheme | "oled",
  accent: string,
  flat = false,
  tone?: string,
  strength: ToneStrength = DEFAULT_TONE_STRENGTH,
): Palette {
  const ramp = RAMPS[kind];
  const at = (step: Step | string) => (typeof step === "string" ? step : stoneStep(step, accent, tone, strength));
  const background = at(ramp.background);
  const surface2 = at(flat ? FLAT_SURFACE2[kind] : ramp.surface2);
  return {
    ...STATES[kind === "light" ? "light" : "dark"],
    background,
    surface: at(ramp.surface),
    surface2,
    surface3: at(ramp.surface3),
    border: at(ramp.border),
    text: at(ramp.text),
    textSub: at(ramp.textSub),
    textMuted: at(ramp.textMuted),
    hover: stoneOf(accent, ramp.hover, HOVER_CHROMA, Infinity),
    scrim: kind === "light" ? "rgba(0, 0, 0, 0.42)" : "rgba(0, 0, 0, 0.5)",
    // tokens.css's 4.5% black or 5.5% white, laid on the ground so a lifted
    // tile keeps it.
    tileRest: kind === "light" ? mixHex(background, "#000000", 0.045) : mixHex(background, "#ffffff", 0.055),
    field: flat ? layOn(background, DEEP_FIELD[kind === "light" ? "light" : "dark"]) : surface2,
  };
}


/**
 * The About card's brand marks per theme, adjusted from the published brand
 * colours to reach the 3:1 a graphic needs: the published Buy Me a Coffee
 * yellow reads 1.14:1 on the light surface, PayPal's navy fails on the dark
 * one. The mail button takes the accent, and the manual's book the yellow of
 * the README's docs button, which is the coffee button's.
 */
export const BRAND: Record<Scheme, Record<"coffee" | "docs" | "paypal" | "bitcoin" | "github", string>> = {
  dark: { coffee: "#ffdd00", docs: "#ffdd00", paypal: "#4fb5f0", bitcoin: "#f7931a", github: "#ffffff" },
  light: { coffee: "#8a6d00", docs: "#8a6d00", paypal: "#003087", bitcoin: "#a85d00", github: "#181717" },
};

/**
 * The brands' own colours, which a README button fills with while pressed,
 * and the ink that holds on each; the values of GlimStone's `.glim-tile-*`.
 */
export const TILE = {
  coffee: { color: "#ffdd00", ink: "#0d0c22" },
  docs: { color: "#ffdd00", ink: "#161616" },
  paypal: { color: "#003087", ink: "#ffffff" },
  bitcoin: { color: "#f7931a", ink: "#161616" },
  github: { color: "#181717", ink: "#ffffff" },
  discord: { color: "#5865f2", ink: "#ffffff" },
  windows: { color: "#0078d4", ink: "#ffffff" },
  apple: { color: "#6e6e73", ink: "#ffffff" },
  linux: { color: "#fcc624", ink: "#161616" },
  flatpak: { color: "#4a90d9", ink: "#ffffff" },
  docker: { color: "#1d63ed", ink: "#ffffff" },
  zip: { color: "#4d5562", ink: "#ffffff" },
  unraid: { color: "#f15a2c", ink: "#ffffff" },
  // GlimStone has no TrueNAS tile, so it takes the blue of its mark, as the README button does.
  truenas: { color: "#0095d5", ink: "#ffffff" },
};

/**
 * The platform marks' colours at rest, GlimStone's `--brand-*`: the dark theme
 * lifts the Windows blue a dark tile would swallow.
 */
export const PLATFORM: Record<Scheme, { windows: string; docker: string; flatpak: string }> = {
  dark: { windows: "#2b88d8", docker: "#2396ed", flatpak: "#4a90d9" },
  light: { windows: "#0078d4", docker: "#2396ed", flatpak: "#4a90d9" },
};

/**
 * The accent as text on a theme: tokens.css's `--accent-ink`, the accent moved
 * to the theme's OKLab ink step, and where that would fall short of 4.5:1, as a
 * picked or a system colour can, pushed on by GlimStone's contrast engine.
 */
export function inkFor(hex: string, scheme: Scheme): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return hex;
  return accentInks(hex)[scheme] ?? (scheme === "light" ? darkenTo(hex, INK_LIGHTNESS.light) : lightenTo(hex, INK_LIGHTNESS.dark));
}

/**
 * `color-mix(in srgb, base, over share)` for two #rrggbb colours, since React
 * Native has no color-mix.
 */
export function mixHex(base: string, over: string, share: number): string {
  const rgb = (hex: string) => {
    const n = parseInt(/^#([0-9a-fA-F]{6})$/.exec(hex)?.[1] ?? "000000", 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const a = rgb(base);
  const b = rgb(over);
  const mixed = a.map((c, i) => Math.round(c + (b[i]! - c) * share));
  return `#${((mixed[0]! << 16) | (mixed[1]! << 8) | mixed[2]!).toString(16).padStart(6, "0")}`;
}

/** An `rgba()` wash laid on a #rrggbb ground, as the screen shows it. */
export function layOn(base: string, rgba: string): string {
  const m = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(rgba);
  if (!m) return base;
  const over = "#" + [m[1], m[2], m[3]].map((c) => Number(c).toString(16).padStart(2, "0")).join("");
  return mixHex(base, over, Number(m[4]));
}

/** A translucent wash of a colour, as rgba since React Native has no color-mix. */
export function softOn(hex: string, alpha = 0.14): string {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return "transparent";
  const n = parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * GlimStone's six type sizes, one per role and the same numbers as the web's
 * --text-* tokens: the status head, an emphasised title, a group's title on a
 * card, body text, the sub-line beside or under a name, and the notch and meta
 * size.
 */
export const text = {
  status: 22,
  title: 16,
  section: 15,
  body: 14,
  subline: 13,
  meta: 12,
} as const;

/** Spacing in the web's 4px steps. */
export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export interface Radii {
  card: number;
  control: number;
  pill: number;
}

/**
 * Corner radii per shape setting, from tokens.css at a 16px root. `soft`
 * flattens pills as well, or switches and badges would ignore the setting.
 * `leaf` rounds only two opposite corners, which cornersFor takes care of.
 */
export const RADII: Record<Shape, Radii> = {
  round: { card: 24, control: 16, pill: 9999 },
  soft: { card: 12, control: 6, pill: 6 },
  square: { card: 0, control: 0, pill: 0 },
  leaf: { card: 20, control: 12, pill: 18 },
};

export function radiusFor(shape: string): Radii {
  return RADII[shape as Shape] ?? RADII[DEFAULT_SHAPE];
}

export interface Corners {
  borderRadius: number;
  borderTopLeftRadius?: number;
  borderTopRightRadius?: number;
  borderBottomLeftRadius?: number;
  borderBottomRightRadius?: number;
}

/**
 * The corner style for each radius, to spread into a style. The leaf rounds
 * the top left and bottom right corners on screen in every language. React
 * Native mirrors left and right corner styles in a right-to-left layout, so
 * there the other diagonal is the one set to zero.
 */
export function cornersFor(shape: string): Record<keyof Radii, Corners> {
  const r = radiusFor(shape);
  const mirrored = I18nManager.isRTL && I18nManager.doLeftAndRightSwapInRTL;
  const round = (borderRadius: number): Corners => {
    if (shape !== "leaf") return { borderRadius };
    return mirrored
      ? { borderRadius, borderTopLeftRadius: 0, borderBottomRightRadius: 0 }
      : { borderRadius, borderTopRightRadius: 0, borderBottomLeftRadius: 0 };
  };
  return { card: round(r.card), control: round(r.control), pill: round(r.pill) };
}

/**
 * Holds a floating menu against the end edge of a button measured with
 * measureInWindow, whose numbers are physical, so in a right-to-left layout it
 * opens from the button's left edge over the screen. React Native swaps `left`
 * and `right` there, as cornersFor notes.
 */
export function endEdge(x: number, width: number, screenWidth: number): { left?: number; right?: number } {
  const rtl = I18nManager.isRTL;
  const offset = Math.max(space.sm, rtl ? x : screenWidth - (x + width));
  const mirrored = rtl && I18nManager.doLeftAndRightSwapInRTL;
  return rtl && !mirrored ? { left: offset } : { right: offset };
}

/** Android's minimum touch target. */
export const TOUCH = 48;
