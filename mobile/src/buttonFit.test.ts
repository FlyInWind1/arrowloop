import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonRowFit, buttonWidth, lineAround, questionCovers, type ButtonParts } from "./buttonFit.ts";

const save: ButtonParts = { word: 40, glyph: 16 };
const cancel: ButtonParts = { word: 60, glyph: 16 };
const row = (fit: "roomy" | "tight" | "words") => buttonWidth(save, fit) + 8 + buttonWidth(cancel, fit);

test("a button gets narrower with each step", () => {
  assert.equal(buttonWidth(save, "roomy"), 16 + 16 + 8 + 40 + 16);
  assert.equal(buttonWidth(save, "tight"), 8 + 16 + 6 + 40 + 8);
  assert.equal(buttonWidth(save, "words"), 8 + 40 + 8);
});

test("a glyph alone stays a square whatever the row does", () => {
  for (const fit of ["roomy", "tight", "words"] as const) assert.equal(buttonWidth({ word: 0, glyph: 16 }, fit), 48);
});

test("a button with an (i) keeps the room for it at its end", () => {
  assert.equal(buttonWidth({ ...save, hint: true }, "words"), 8 + 40 + 36);
});

test("a window's foot closes up first, then drops its glyphs, and wraps at its normal size", () => {
  const both = [save, cancel];
  assert.equal(buttonRowFit(both, row("roomy"), true), "roomy");
  assert.equal(buttonRowFit(both, row("roomy") - 1, true), "tight");
  assert.equal(buttonRowFit(both, row("tight") - 1, true), "words");
  assert.equal(buttonRowFit(both, row("words") - 1, true), "roomy");
});

test("a row in a card wraps with its glyphs", () => {
  const both = [save, cancel];
  assert.equal(buttonRowFit(both, row("roomy") - 1), "tight");
  assert.equal(buttonRowFit(both, row("tight") - 1), "roomy");
  assert.equal(buttonRowFit([{ word: 300, glyph: 18 }], 280), "tight");
});

test("a row nobody has measured keeps its normal size", () => {
  assert.equal(buttonRowFit([save, cancel], 0), "roomy");
});

test("a question lies over the row only where it has no room beside the others", () => {
  const question: ButtonParts = { word: 120, glyph: 16 };
  const beside = buttonWidth(question, "roomy") + 8 + buttonWidth(cancel, "roomy");
  assert.equal(questionCovers([cancel], question, beside, "roomy"), false);
  assert.equal(questionCovers([cancel], question, beside - 1, "roomy"), true);
  assert.equal(questionCovers([], question, 50, "roomy"), true);
});

test("a row that has to wrap moves its buttons together only as far as the widest needs for a line", () => {
  const short = { word: 200, glyph: 18 };
  assert.equal(buttonRowFit([short, short], 260, true), "roomy");
  assert.equal(buttonRowFit([short, short], 250, true), "tight");
  assert.equal(buttonRowFit([short, short], 220, true), "words");
  assert.equal(buttonRowFit([{ word: 300, glyph: 18, hint: true }], 280, true), "words");
});

test("a question in a row that wraps takes only the line its button stands on", () => {
  const places = {
    both: { x: 100, y: 0, width: 200, height: 48 },
    left: { x: 40, y: 56, width: 120, height: 48 },
    right: { x: 168, y: 56, width: 132, height: 60 },
  };
  assert.deepEqual(lineAround(places, "both"), { ids: ["both"], x: 100, y: 0, width: 200, height: 48 });
  assert.deepEqual(lineAround(places, "left"), { ids: ["left", "right"], x: 40, y: 56, width: 260, height: 60 });
  assert.equal(lineAround(places, "gone"), null);
});
