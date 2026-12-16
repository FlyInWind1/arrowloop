import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(SRC, "otherInstances.tsx"), "utf8");
const page = readFileSync(join(SRC, "screens", "Instances.tsx"), "utf8");
const ui = readFileSync(join(SRC, "ui.tsx"), "utf8");

const cards = source.slice(source.indexOf("export function OtherInstances("), source.indexOf("export function useOtherInstances("));

test("each other instance stands on the instance card with the glyph of its kind, its kind and its jobs", () => {
  assert.match(cards, /<InstanceCard\b/);
  assert.doesNotMatch(cards, /<Section\b/);
  assert.match(cards, /const glyph = instanceKindOf\(other\.deployment\)/);
  assert.match(cards, /kind=\{glyph\}/);
  assert.match(cards, /logo=\{glyph \? undefined : <Image source=\{MARK\}/);
  assert.match(source, /const MARK = require\("\.\.\/assets\/icon\.png"\)/);
  assert.match(cards, /eyebrow=\{other\.name \? kind : undefined\}/);
  assert.match(cards, /<OtherJob key=\{job\.name\}/);
});

test("the card says whether the instance answers and counts its jobs", () => {
  assert.match(cards, /badges=\{/);
  assert.match(source, /t\("relay\.connected"\)/);
  assert.match(source, /t\("pairing\.notReachable"\)/);
  assert.match(cards, /figures=\{other\.state === "ok" \? jobFigures\(jobs, t\) : undefined\}/);
  assert.match(cards, /facts=\{\[other\.address\]\}/);
});

test("the phone's instance card has the anatomy of GlimStone's", () => {
  const card = ui.slice(ui.indexOf("export function InstanceCard("));
  for (const part of ["logo", "kind", "name", "eyebrow", "badges", "facts", "figures", "hue", "children", "actions"]) {
    assert.match(card.slice(0, card.indexOf("}) {")), new RegExp(`\\b${part}\\b`), part);
  }
  assert.match(card, /<CardFill\.Provider value=\{fill\}>/);
  assert.match(card, /<SvgXml xml=\{kindGlyphSvg\(kind, KIND_GLYPH\)\}[^>]*color=\{contrastOn\(fill\)\}/);
});

test("a failed read of the paired instances keeps the ones read before", () => {
  const hook = source.slice(source.indexOf("export function useOtherInstances("));
  const load = hook.slice(hook.indexOf("api.instances().then("), hook.indexOf("}, []);"));
  assert.doesNotMatch(load, /setInstances\(\[\]\)/);
  assert.match(load, /\(e: Error\) => setError\(e\.message\)/);
});

test("the instances page says why it has no answer rather than that nothing is paired", () => {
  assert.match(page, /reading=\{\(reason\) =>/);
  assert.match(page, /title=\{t\("history\.working"\)\} detail=\{reason \|\| undefined\}/);
});
