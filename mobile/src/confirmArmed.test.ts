import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { CONFIRM_ARMED_MS } from "@glimstone/core/confirmButton";
import { oklabOf } from "../../web/src/lib/oklab.ts";
import { armedPaint } from "./confirmArmed.ts";

test("an armed confirm button stands in the fail hue with the surface as its ink", () => {
  const paint = armedPaint("#be2e31", "#f7f7f8", "light");
  assert.equal(paint.ground, "#be2e31");
  assert.equal(paint.ink, "#f7f7f8");
});

test("the draining bar is darker than the button on light and lighter on dark", () => {
  const light = armedPaint("#be2e31", "#ffffff", "light");
  assert.ok(oklabOf(light.drain)[0] < oklabOf(light.ground)[0]);
  assert.ok(Math.abs(oklabOf(light.drain)[0] - oklabOf(light.ground)[0] * 0.78) < 0.01);
  const dark = armedPaint("#f68482", "#1a1a1a", "dark");
  assert.ok(oklabOf(dark.drain)[0] > oklabOf(dark.ground)[0]);
});

test("the draining bar keeps the fail hue", () => {
  for (const scheme of ["light", "dark"] as const) {
    const fail = scheme === "light" ? "#be2e31" : "#f68482";
    const [, a, b] = oklabOf(fail);
    const [, da, db] = oklabOf(armedPaint(fail, "#000000", scheme).drain);
    assert.ok(Math.abs(Math.atan2(db, da) - Math.atan2(b, a)) < 0.05, scheme);
  }
});

test("GlimStone's stylesheet mixes the bar with the same shares and drains it over the armed time", () => {
  const tokens = readFileSync(createRequire(import.meta.url).resolve("@glimstone/core/tokens.css"), "utf8");
  assert.match(tokens, /--confirm-button-drain: light-dark\(color-mix\(in oklab, var\(--status-fail-solid\), black 22%\), color-mix\(in oklab, var\(--status-fail-solid\), white 30%\)\)/);
  assert.equal(Number(/--confirm-button-armed: (\d+)ms/.exec(tokens)?.[1]), CONFIRM_ARMED_MS);
});
