import assert from "node:assert/strict";
import { test } from "node:test";

import { besideWidth, choiceFit, lineWidth } from "./choiceFit.ts";
import { fieldPlace } from "./layout.ts";

test("segments share the line evenly while the widest fits every share", () => {
  assert.deepEqual(choiceFit([60, 80, 70], 300), { shown: "even", even: 248, content: 218 });
});

test("labels of very different lengths take their own widths before they give way to a list", () => {
  assert.equal(choiceFit([40, 160, 40], 300).shown, "content");
  assert.equal(choiceFit([140, 160, 140], 300).shown, "list");
});

test("a selector short of room drops its glyphs before it becomes a list", () => {
  assert.equal(choiceFit([140, 160, 140], 300, [120, 140, 120]).shown, "list");
  const fit = choiceFit([110, 120, 90], 300, [90, 100, 70]);
  assert.deepEqual(fit, { shown: "content", even: 308, content: 268, words: true });
  assert.equal(lineWidth(fit), 268);
});

test("a selector keeps its glyphs while they fit beside its words", () => {
  assert.equal(choiceFit([60, 80, 70], 300, [40, 60, 50]).words, undefined);
});

test("on a line of its own a selector ends where its segments do", () => {
  assert.equal(lineWidth(choiceFit([60, 80, 70], 300)), 248);
  assert.equal(lineWidth(choiceFit([40, 160, 40], 300)), 248);
});

test("beside its name a selector shares evenly, then takes its labels' widths", () => {
  const fit = choiceFit([40, 100], 300);
  assert.equal(besideWidth(fit, 300, 80), fit.even);
  assert.equal(besideWidth(fit, 300, 130), fit.content);
});

test("a selector takes the card's fields under their names once not even its labels fit beside its own", () => {
  const { content } = choiceFit([90, 120], 320);
  assert.equal(fieldPlace([{ room: 320, name: 100, box: content, own: true }, { room: 320, name: 60, box: 80 }]).below, true);
});

test("a selector beside its name lends its width to no other field", () => {
  assert.deepEqual(
    fieldPlace([{ room: 340, name: 60, box: 200, own: true }, { room: 340, name: 60, box: 80 }]),
    { width: 80, below: false },
  );
});
