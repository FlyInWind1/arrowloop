import { oklabOf, srgbOf } from "../../../web/src/lib/oklab.ts";
import type { MotionLevel } from "../motionNative.ts";

/** A part that pops in and then moves on its own, and the point it turns about. */
export interface Moving {
  markup: string;
  at: [number, number];
}

/** An empty picture in the parts the web's motion engine moves one by one. */
export interface Drawing {
  body: string;
  detail?: string;
  /** The yellow plus of a card whose way out is adding something. */
  add?: Moving;
  /** A yellow part of the thing that pops and drifts in place of the plus. */
  mark?: Moving;
  motes: Moving[];
}

/** The picture's own units, as the web draws it. */
export const VIEW = { width: 200, height: 150 } as const;

/** How tall the picture of an empty card stands, 10rem, and on a card about signing in, 4.5rem. */
export const PICTURE_HEIGHT = 160;
export const SIGN_IN_PICTURE_HEIGHT = 72;

export type ArtRole = "accent" | "accent-shade" | "stone" | "stone-shade" | "deep" | "detail" | "cut" | "ok" | "ok-shade";

export type ArtPalette = Record<ArtRole, string>;

/** `color-mix(in oklab, a share, b)` for two #rrggbb colours. */
export function mixOklab(a: string, share: number, b: string): string {
  const x = oklabOf(a);
  const y = oklabOf(b);
  return srgbOf([0, 1, 2].map((i) => x[i]! * share + y[i]! * (1 - share)) as [number, number, number]);
}

/** A colour's oklab lightness scaled by `factor`, its hue and chroma kept, as `oklab(from c calc(l * factor) a b)`. */
export function deepenOklab(c: string, factor: number): string {
  const [l, a, b] = oklabOf(c);
  return srgbOf([l * factor, a, b]);
}

/**
 * The picture palette GlimStone's tokens.css gives `.glim-art`, from the
 * theme's colours. Its accent rule is a light-dark() pair: on the light scheme
 * the accent stands pure and its shade sinks toward a deepened ink, since
 * black turns a yellow olive, and on the dark scheme the accent leans toward
 * its ink and the shade mixes toward black. The light scheme's stone and
 * ground take in some of the text, or both fade into a card. The stone's shade
 * keeps more stone on the dark scheme, or it fades into a window's surface,
 * while OLED's black ground pulls it under the window at the light share.
 */
export function artPalette(c: {
  scheme: "light" | "dark";
  oled: boolean;
  accent: string;
  accentInk: string;
  surface3: string;
  background: string;
  textMuted: string;
  text: string;
  okSolid: string;
}): ArtPalette {
  const light = c.scheme === "light";
  const accent = light ? c.accent : mixOklab(c.accent, 0.5, c.accentInk);
  const stone = light ? mixOklab(c.surface3, 0.72, c.text) : c.surface3;
  const deep = light ? mixOklab(c.background, 0.88, c.text) : c.background;
  const ok = c.okSolid;
  return {
    accent,
    "accent-shade": light ? mixOklab(c.accent, 0.5, deepenOklab(c.accentInk, 0.8)) : mixOklab(accent, 0.76, "#000000"),
    stone,
    "stone-shade": mixOklab(stone, light || c.oled ? 0.55 : 0.75, deep),
    deep,
    detail: c.textMuted,
    cut: c.text,
    ok,
    "ok-shade": mixOklab(ok, 0.78, "#000000"),
  };
}

/** One part as a picture of its own, its classes turned into the palette's colours. */
export function partXml(markup: string, palette: ArtPalette): string {
  const painted = markup.replace(/class="glim-art-(fill|stroke)-([a-z-]+)"/g, (whole, how: string, role: string) => {
    const colour = palette[role as ArtRole];
    return colour ? `${how}="${colour}"` : whole;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW.width} ${VIEW.height}">${painted}</svg>`;
}

/**
 * The numbers a picture moves by at each level, GlimStone's --motion-art-*
 * dials: how long a part takes and how long the next one waits, in ms, how far
 * a layer rises from its depth and how far the scene tilts, and how far the
 * plus drifts and a spark circles once it has landed.
 */
export interface ArtMotion {
  dur: number;
  step: number;
  depth: number;
  tilt: number;
  idle: number;
}

export const ART_MOTION: Record<MotionLevel, ArtMotion> = {
  off: { dur: 0, step: 0, depth: 0, tilt: 0, idle: 0 },
  subtle: { dur: 520, step: 110, depth: 0.018, tilt: 8, idle: 0.6 },
  wild: { dur: 760, step: 160, depth: 0.032, tilt: 16, idle: 1 },
  storm: { dur: 1100, step: 230, depth: 0.05, tilt: 26, idle: 1.5 },
};

/** The layer each part comes in on, deeper ones later, as the web numbers them. */
export function layerOf(part: "body" | "detail" | "accent" | "mote", mote = 0): number {
  return { body: 1, detail: 2, accent: 3, mote: 4 + 2 * mote }[part];
}

/** When a part pops, in ms after the picture appears. */
export function popDelay(layer: number, m: ArtMotion): number {
  return m.dur * 0.6 + layer * m.step;
}

/** How often a part moves before it stops for good, about three minutes at `wild`. */
export const IDLE_ROUNDS = 18;

/** When a popped part starts to idle, and how long it then moves and rests in each round. */
export function idleOf(layer: number, m: ArtMotion): { from: number; move: number; rest: number } {
  return { from: m.dur * 1.6 + layer * m.step, move: m.dur * 4.5, rest: m.dur * 9 };
}

/** The reach of a small picture's drift and of a spark's circle, in the picture's units. */
export const DRIFT = { x: 14, y: -12 } as const;
export const ORBIT_RADIUS = 12;
