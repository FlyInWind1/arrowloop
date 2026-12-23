import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { contrastRatio } from "@glimstone/core/contrast";
import { stoneOf } from "@glimstone/core/oklab";
import { ACCENTS } from "../../web/src/lib/appearance.ts";
import { DEEP_FIELD, FIELD_FOCUS, FLAT_SURFACE2, RAMPS, stoneStep, TONE_STRENGTH, type Ramp, type Step } from "./stone.ts";

const require = createRequire(import.meta.url);

interface Token {
  $value: string;
  $extensions?: { "org.glimstone"?: { dark?: string; modes?: { oled?: { dark?: string } } } };
}

function tokens(file: string): Record<string, Record<string, Token>> {
  return JSON.parse(readFileSync(require.resolve(`@glimstone/core/tokens/${file}`), "utf8"));
}

const colour = tokens("colour.tokens.json").colour!;
const hover = tokens("hover-tint.tokens.json")["hover-tint"]!.hover!;

/** A token's value on one look: light, dark, or dark under OLED. */
function on(token: Token, look: keyof typeof RAMPS): string {
  const own = token.$extensions?.["org.glimstone"];
  if (look === "light") return token.$value;
  if (look === "oled") return own?.modes?.oled?.dark ?? own!.dark!;
  return own!.dark!;
}

/** A stone step out of `oklch(from tone L calc(min(calc(c * S), C) * strength) h)`, or the plain colour. */
function step(value: string): Step | string {
  const m = /^oklch\(from \{tone\.tone\} ([\d.]+) calc\(min\(calc\(c \* ([\d.]+)\), ([\d.]+)\) \* \{tone\.tone-strength\}\) h\)$/.exec(value);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : value;
}

const NAMES: Record<Exclude<keyof Ramp, "hover">, string> = {
  background: "stone-ground",
  surface: "stone-surface",
  surface2: "stone-surface2",
  surface3: "stone-surface3",
  border: "stone-border",
  text: "stone-text",
  textSub: "stone-text-sub",
  textMuted: "stone-text-muted",
};

for (const look of ["light", "dark", "oled"] as const) {
  test(`the ${look} ramp takes GlimStone's steps`, () => {
    for (const [key, name] of Object.entries(NAMES)) {
      assert.deepEqual(RAMPS[look][key as keyof typeof NAMES], step(on(colour[name]!, look)), `${look} ${key}`);
    }
    const lightness = /^oklab\(from \{colour\.accent\} ([\d.]+) /.exec(on(hover, look))?.[1];
    assert.equal(RAMPS[look].hover, Number(lightness), `${look} hover`);
  });
}

test("under OLED a card stays a visible step off the black for every preset", () => {
  for (const { hex } of ACCENTS) {
    const card = stoneOf(hex, ...RAMPS.oled.surface);
    assert.ok(contrastRatio(card, "#000000") >= 1.2, `${hex}: ${contrastRatio(card, "#000000").toFixed(2)}`);
  }
});

/** The two halves of the surface2 GlimStone sets inside a card without cards, from tokens.css. */
function flatSurface2(oled: boolean): { light: Step; dark: Step } {
  const css = readFileSync(require.resolve("@glimstone/core/tokens.css"), "utf8");
  const selector = oled ? ':where(:root[data-layout="flat"][data-oled]) :is(.glim-card, .glim-panel) {' : ':where(:root[data-layout="flat"]) :is(.glim-card, .glim-panel) {';
  const blocks = css.split(selector).slice(1).map((rest) => rest.slice(0, rest.indexOf("}")));
  const rule = blocks.find((block) => block.includes("--stone-surface2:"));
  const steps = [...(rule ?? "").matchAll(/oklch\(from var\(--tone\) ([\d.]+) calc\(min\(calc\(c \* ([\d.]+)\), ([\d.]+)\) \* var\(--tone-strength\)\) h\)/g)];
  assert.equal(steps.length, 2, "no surface2 for cards without cards in tokens.css");
  const [light, dark] = steps.map((m): Step => [Number(m[1]), Number(m[2]), Number(m[3])]);
  return { light: light!, dark: dark! };
}

test("inside a card without cards surface2 takes GlimStone's steps", () => {
  assert.deepEqual(FLAT_SURFACE2.light, flatSurface2(false).light);
  assert.deepEqual(FLAT_SURFACE2.dark, flatSurface2(false).dark);
  assert.deepEqual(FLAT_SURFACE2.oled, flatSurface2(true).dark);
});

test("there a quiet button stands off the light ground and muted text on it keeps 4.5:1", () => {
  for (const { hex } of ACCENTS) {
    const ground = stoneOf(hex, ...(RAMPS.light.background as Step));
    const flat = stoneOf(hex, ...FLAT_SURFACE2.light);
    const muted = stoneOf(hex, ...RAMPS.light.textMuted);
    assert.ok(contrastRatio(flat, ground) > contrastRatio(stoneOf(hex, ...RAMPS.light.surface2), ground), hex);
    assert.ok(contrastRatio(muted, flat) >= 4.5, `${hex}: ${contrastRatio(muted, flat).toFixed(2)}`);
  }
});

test("a field there takes the deeper wash a well's fields take", () => {
  const rest = tokens("field.tokens.json").field!["field-rest"] as unknown as {
    $extensions: { "org.glimstone": { modes: { nested: { light: string; dark: string } } } };
  };
  assert.deepEqual(DEEP_FIELD, rest.$extensions["org.glimstone"].modes.nested);
});

test("a field with the keyboard takes the accent on light and GlimStone's brightest step on dark", () => {
  const focus = tokens("field.tokens.json").field!["field-focus"]!;
  const share = /^color-mix\(in srgb, \{colour\.accent\} (\d+)%, transparent\)$/.exec(focus.$value)?.[1];
  assert.equal(Number(share) / 100, FIELD_FOCUS.light);
  assert.equal(focus.$extensions!["org.glimstone"]!.dark, FIELD_FOCUS.dark);
});

test("each strength leans the stone as far as GlimStone's tone tokens say", () => {
  const strength = (tokens("tone.tokens.json").tone!["tone-strength"] as unknown as {
    $value: number;
    $extensions: { "org.glimstone": { modes: { neutral: number; strong: number } } };
  });
  assert.deepEqual(TONE_STRENGTH, { neutral: 0, soft: strength.$value, ...strength.$extensions["org.glimstone"].modes });
});

test("the stone follows the accent until it has a tone of its own", () => {
  const card = RAMPS.dark.surface;
  assert.equal(stoneStep(card, "#FCC419", undefined, "soft"), stoneOf("#FCC419", ...card));
  assert.equal(stoneStep(card, "#FCC419", "#1D99F3", "soft"), stoneOf("#1D99F3", ...card));
});

test("neutral leaves the stone grey and strong leans it further than soft", () => {
  const ground = RAMPS.light.background as Step;
  const grey = stoneStep(ground, "#1D99F3", undefined, "neutral");
  assert.equal(grey.slice(1, 3), grey.slice(3, 5));
  assert.equal(grey.slice(3, 5), grey.slice(5, 7));
  const lean = (hex: string) => Math.abs(parseInt(hex.slice(1, 3), 16) - parseInt(hex.slice(5, 7), 16));
  assert.ok(lean(stoneStep(ground, "#1D99F3", undefined, "strong")) > lean(stoneStep(ground, "#1D99F3", undefined, "soft")));
});

test("text keeps 4.5:1 on the card under every tone at full strength", () => {
  for (const look of ["light", "dark"] as const) {
    for (const { hex } of ACCENTS) {
      const card = stoneStep(RAMPS[look].surface, "#FCC419", hex, "strong");
      for (const key of ["text", "textSub", "textMuted"] as const) {
        const ink = stoneStep(RAMPS[look][key], "#FCC419", hex, "strong");
        assert.ok(contrastRatio(ink, card) >= 4.5, `${look} ${key} on ${hex}: ${contrastRatio(ink, card).toFixed(2)}`);
      }
    }
  }
});
