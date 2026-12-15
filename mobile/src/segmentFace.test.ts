import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { segmentFace } from "./segmentFace.ts";

const SRC = dirname(fileURLToPath(import.meta.url));
const drawn = () => null;

test("a glyph the screen draws itself stands beside its label as the label setting says", () => {
  assert.deepEqual(segmentFace({ glyph: drawn }, "textGlyph"), { glyph: true, word: true });
  assert.deepEqual(segmentFace({ glyph: drawn }, "glyph"), { glyph: true, word: false });
  assert.deepEqual(segmentFace({ glyph: drawn }, "text"), { glyph: false, word: true });
});

test("a mark stands in place of its label whatever the label setting says", () => {
  assert.deepEqual(segmentFace({ mark: drawn }, "textGlyph"), { glyph: false, word: false });
  assert.deepEqual(segmentFace({ mark: drawn }, "text"), { glyph: false, word: false });
});

test("the relay card names each route beside its glyph", () => {
  const screen = readFileSync(join(SRC, "screens", "Pairing.tsx"), "utf8");
  const card = /function RelayCard\([\s\S]*?\n}\n/.exec(screen)?.[0] ?? "";
  const options = /options=\{MODES\.map\([\s\S]*?\}\)\)\}/.exec(card)?.[0] ?? "";
  assert.match(options, /label: words\[m\]/);
  assert.match(options, /glyph: \(ink: string\) => <RouteMark/);
  assert.doesNotMatch(options, /\bmark:/);
});
