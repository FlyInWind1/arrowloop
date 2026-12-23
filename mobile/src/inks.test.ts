import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { GLYPH_LIGHTNESS, oklabOf } from "@glimstone/core/oklab";
import { ACCENTS, RAINBOW } from "../../web/src/lib/appearance.ts";
import { BRAND, glyphFor, inkFor } from "./inks.ts";

const css = readFileSync(createRequire(import.meta.url).resolve("@glimstone/core/tokens.css"), "utf8");
const COLOURS = [...ACCENTS.map(({ hex }) => hex), ...RAINBOW];

test("on light a glyph keeps the accent clean, and only one paler than GlimStone's step comes down to it", () => {
  for (const hex of COLOURS) {
    const glyph = glyphFor(hex, "light");
    if (oklabOf(hex)[0] <= GLYPH_LIGHTNESS.light) assert.equal(glyph.toLowerCase(), hex.toLowerCase());
    else assert.ok(Math.abs(oklabOf(glyph)[0] - GLYPH_LIGHTNESS.light) < 0.01, `${hex} became ${glyph}`);
  }
  assert.ok(Math.abs(oklabOf(glyphFor("#fff3bf", "light"))[0] - GLYPH_LIGHTNESS.light) < 0.01);
});

test("on dark a glyph wears the accent's ink", () => {
  for (const hex of COLOURS) assert.equal(glyphFor(hex, "dark"), inkFor(hex, "dark"));
});

test("a colour that is no hex goes through untouched", () => {
  for (const scheme of ["light", "dark"] as const) assert.equal(glyphFor("transparent", scheme), "transparent");
});

test("the brand marks wear GlimStone's brand colours on both themes", () => {
  for (const name of ["coffee", "docs", "paypal", "bitcoin", "github"] as const) {
    const [, light, dark] = new RegExp(`--brand-${name}: light-dark\\((#\\w+), (#\\w+)\\);`).exec(css)!;
    assert.deepEqual([BRAND.light[name], BRAND.dark[name]], [light, dark], name);
  }
});
