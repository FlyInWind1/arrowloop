import { oklabOf, srgbOf } from "../../web/src/lib/oklab.ts";

/**
 * The colours of an armed confirm button, as tokens.css paints
 * `.glim-confirm-button--armed`: the fail hue under the surface's ink, and the
 * bar that drains across it mixed in OKLab, 22 per cent toward black on light
 * and 30 toward white on dark.
 */
export function armedPaint(failSolid: string, surface: string, scheme: "dark" | "light"): { ground: string; ink: string; drain: string } {
  const [l, a, b] = oklabOf(failSolid);
  const [toward, share] = scheme === "light" ? [0, 0.22] : [1, 0.3];
  const drain = srgbOf([l + (toward - l) * share, a * (1 - share), b * (1 - share)]);
  return { ground: failSolid, ink: surface, drain };
}
