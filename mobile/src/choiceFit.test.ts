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
