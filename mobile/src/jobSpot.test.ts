import assert from "node:assert/strict";
import { test } from "node:test";
import { durationWritten, foldOf, spotOf } from "./jobSpot.ts";

test("a refused timestamp tolerance is said at its own field", () => {
  assert.equal(spotOf('job "Photos": modWindow "two": time: invalid duration "two"'), "modWindow");
});

test("a refused way to compare files is said at its own field", () => {
  assert.equal(spotOf('job "Photos": compareBy "date": it has to be auto, size, content or name'), "compareBy");
});

test("a refused quiet period is still said at the quiet period", () => {
  assert.equal(spotOf('job "Photos": quietPeriod "x": time: invalid duration "x"'), "quiet");
});

test("an emptied tolerance is written as an exact comparison rather than left unset", () => {
  assert.equal(durationWritten(""), "0s");
  assert.equal(durationWritten("  "), "0s");
});

test("a typed tolerance is written as the engine spells it", () => {
  assert.equal(durationWritten(" 2s "), "2s");
});

test("a refused wait for a lost connection is said at its fields, in the transfer part", () => {
  assert.equal(spotOf('job "Photos": reconnectTries 500: it has to be a number of tries from 1 to 100'), "reconnect");
  assert.equal(spotOf('job "Photos": reconnectPause "2h": it has to be from 5s to 1h0m0s'), "reconnect");
  assert.equal(foldOf("reconnect"), "transfer");
});
