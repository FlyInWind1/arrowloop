import assert from "node:assert/strict";
import { test } from "node:test";
import { infoOutline } from "./infoOutline.ts";

test("the outline is a circle, a rounded square or a square, as the corner says", () => {
  assert.equal(infoOutline(8), "M8 0H8A8 8 0 0 1 16 8V8A8 8 0 0 1 8 16H8A8 8 0 0 1 0 8V8A8 8 0 0 1 8 0Z");
  assert.equal(infoOutline(3), "M3 0H13A3 3 0 0 1 16 3V13A3 3 0 0 1 13 16H3A3 3 0 0 1 0 13V3A3 3 0 0 1 3 0Z");
  assert.equal(infoOutline(0), "M0 0H16V16H0Z");
});

test("a corner past half the box is still a circle", () => {
  assert.equal(infoOutline(8.5), infoOutline(8));
});

test("the leaf rounds the top left and bottom right corners alone", () => {
  assert.equal(infoOutline(6, { leaf: true }), "M6 0H16V10A6 6 0 0 1 10 16H0V6A6 6 0 0 1 6 0Z");
});

test("an inset keeps the corner concentric", () => {
  assert.equal(infoOutline(3, { inset: 1 }), "M3 1H13A2 2 0 0 1 15 3V13A2 2 0 0 1 13 15H3A2 2 0 0 1 1 13V3A2 2 0 0 1 3 1Z");
  assert.equal(infoOutline(0, { inset: 1 }), "M1 1H15V15H1Z");
});
