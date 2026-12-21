import assert from "node:assert/strict";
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
