import assert from "node:assert/strict";
import { test } from "node:test";
import { durationWritten, partOf, spotOf } from "./jobSpot.ts";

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

test("a refused wait for a lost connection is said at its field, under the tab for the transfer", () => {
  assert.equal(spotOf('job "Photos": reconnectFor "1s": it has to be from 5s to 100h0m0s'), "reconnect");
  assert.equal(partOf("reconnect"), "transfer");
});

test("a name another job has is said at the name, whatever it reads", () => {
  assert.equal(spotOf('two jobs are both called "Left schedule"'), "name");
});

test("a refused mode is said at the mode, and a job called so is not taken for one", () => {
  assert.equal(spotOf('job "Photos" says mode "copy"; it has to be sync, mirror, move or once'), "mode");
  assert.equal(spotOf('job "Night mode": quietPeriod "x": time: invalid duration "x"'), "quiet");
});
