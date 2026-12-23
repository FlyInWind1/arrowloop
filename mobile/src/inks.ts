// What a colour becomes where it is read or drawn on a theme's own surfaces,
// as tokens.css works it out.

import { GLYPH_LIGHTNESS } from "@glimstone/core/oklab";

import { accentInks } from "../../web/src/lib/contrast.ts";
import { darkenTo, INK_LIGHTNESS, lightenTo } from "../../web/src/lib/oklab.ts";

export type Scheme = "dark" | "light";

const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * The About card's brand marks per theme, tokens.css's `--brand-*`: the
 * published colours, moved where a surface would swallow them. The mail button
 * takes the accent, and the manual's book the yellow of the README's docs
 * button, which is the coffee button's.
 */
export const BRAND: Record<Scheme, Record<"coffee" | "docs" | "paypal" | "bitcoin" | "github", string>> = {
  dark: { coffee: "#ffdd00", docs: "#ffdd00", paypal: "#4fb5f0", bitcoin: "#f7931a", github: "#ffffff" },
  light: { coffee: "#ffcc00", docs: "#ffcc00", paypal: "#003087", bitcoin: "#f7931a", github: "#181717" },
};

/**
 * The accent as text on a theme: tokens.css's `--accent-ink`, the accent moved
 * to the theme's OKLab ink step, and where that would fall short of 4.5:1, as a
 * picked or a system colour can, pushed on by GlimStone's contrast engine.
 */
export function inkFor(hex: string, scheme: Scheme): string {
  if (!HEX.test(hex)) return hex;
  return accentInks(hex)[scheme] ?? (scheme === "light" ? darkenTo(hex, INK_LIGHTNESS.light) : lightenTo(hex, INK_LIGHTNESS.dark));
}

/**
 * The accent as a glyph on a theme, `--accent-glyph`. A glyph is a shape and
 * not text, so on light it keeps the colour clean and only one too pale for a
 * white card comes down.
 */
export function glyphFor(hex: string, scheme: Scheme): string {
  if (scheme === "dark" || !HEX.test(hex)) return inkFor(hex, scheme);
  return darkenTo(hex, GLYPH_LIGHTNESS.light);
}
