// GlimStone's stone ramps as tokens.css writes them, one per look the phone
// draws. stone.test.ts holds them to @glimstone/core's colour tokens.

import type { ToneStrength } from "../../web/src/lib/appearance.ts";
import { stoneOf } from "../../web/src/lib/oklab.ts";

/** A stone step as tokens.css writes it: the OKLab lightness, and the share of the tone's chroma with its cap. */
export type Step = [lightness: number, share: number, cap: number];

/** The share and cap most steps take. */
const SHARE = [0.07, 0.011] as const;

export interface Ramp {
  background: Step | string;
  surface: Step;
  surface2: Step;
  surface3: Step;
  border: Step;
  text: Step;
  textSub: Step;
  textMuted: Step;
  /** The lightness the one hover takes, with a fixed share of the accent's chroma. */
  hover: number;
}

export const RAMPS: Record<"dark" | "light" | "oled", Ramp> = {
  dark: {
    background: [0.175, ...SHARE],
    surface: [0.235, ...SHARE],
    surface2: [0.29, ...SHARE],
    surface3: [0.36, ...SHARE],
    border: [0.3, ...SHARE],
    text: [0.95, 0.03, 0.005],
    textSub: [0.8, 0.05, 0.009],
    textMuted: [0.67, ...SHARE],
    hover: 0.345,
  },
  light: {
    background: [0.975, 0.03, 0.005],
    surface: [0.997, 0.01, 0.002],
    surface2: [0.955, 0.03, 0.005],
    surface3: [0.905, 0.035, 0.006],
    border: [0.905, 0.035, 0.006],
    text: [0.2, 0.05, 0.009],
    textSub: [0.43, ...SHARE],
    textMuted: [0.52, ...SHARE],
    hover: 0.885,
  },
  // GlimStone's rule 43: true black under a card that stays a visible step off
  // it, since no shadow shows on black. The surfaces keep their order and the
  // text and the state colours stay as dark has them.
  oled: {
    background: "#000000",
    surface: [0.22, ...SHARE],
    surface2: [0.28, ...SHARE],
    surface3: [0.335, ...SHARE],
    border: [0.28, ...SHARE],
    text: [0.95, 0.03, 0.005],
    textSub: [0.8, 0.05, 0.009],
    textMuted: [0.67, ...SHARE],
    hover: 0.315,
  },
};

/**
 * Surface2 inside a card without cards, which lies on the ground. The light
 * ground sits within a hair of surface2, so there it moves one step down, far
 * enough for a quiet button to stand off the ground.
 */
export const FLAT_SURFACE2: Record<keyof typeof RAMPS, Step> = {
  dark: RAMPS.dark.surface2,
  light: [0.94, 0.03, 0.005],
  oled: RAMPS.oled.surface2,
};

/** A field's wash in a well and in a card without cards, the deeper of GlimStone's two field steps. */
export const DEEP_FIELD = { light: "rgba(0, 0, 0, 0.06)", dark: "rgba(255, 255, 255, 0.09)" } as const;

/** A field with the keyboard: the share of accent in its ground on light, a wash on dark. */
export const FIELD_FOCUS = { light: 0.14, dark: "rgba(255, 255, 255, 0.13)" } as const;

/** How much of the accent's chroma the hover takes. */
export const HOVER_CHROMA = 0.22;

/** How far each strength takes the stone's share of the tone and its cap. */
export const TONE_STRENGTH: Record<ToneStrength, number> = { neutral: 0, soft: 1, strong: 3 };

/** A stone step in the ground tone's hue, which is the accent's until the tone is set. */
export function stoneStep(step: Step, accent: string, tone: string | undefined, strength: ToneStrength): string {
  return stoneOf(tone ?? accent, ...step, TONE_STRENGTH[strength]);
}
