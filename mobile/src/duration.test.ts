import assert from "node:assert/strict";
import { test } from "node:test";
import { dayWord, readDuration, writeDuration } from "./duration.ts";

test("a whole number in one unit stays in that unit", () => {
  assert.deepEqual(readDuration("30s"), { amount: 30, unit: "s" });
  assert.deepEqual(readDuration("60s"), { amount: 60, unit: "s" });
  assert.deepEqual(readDuration(" 5m "), { amount: 5, unit: "m" });
  assert.deepEqual(readDuration("0h"), { amount: 0, unit: "h" });
});

test("a compound duration keeps its total in the largest unit that loses nothing", () => {
  assert.deepEqual(readDuration("1m30s"), { amount: 90, unit: "s" });
  assert.deepEqual(readDuration("1h30m0s"), { amount: 90, unit: "m" });
  assert.deepEqual(readDuration("2h0m0s"), { amount: 2, unit: "h" });
  assert.deepEqual(readDuration("1.5h"), { amount: 90, unit: "m" });
});

test("a bare number means seconds", () => {
  assert.deepEqual(readDuration("45"), { amount: 45, unit: "s" });
});

test("nothing and what is no duration in these units read as none", () => {
  for (const text of ["", "soon", "500ms", "-5s"]) assert.deepEqual(readDuration(text), { amount: 0, unit: "s" }, text);
});

test("a duration is written as the engine spells it, and none as an empty text", () => {
  assert.equal(writeDuration(5, "m"), "5m");
  assert.equal(writeDuration(0, "h"), "");
});

test("a day is counted in the reader's language", () => {
  assert.equal(dayWord(1, "en"), "day");
  assert.equal(dayWord(3, "en"), "days");
  assert.equal(dayWord(1, "de"), "Tag");
  assert.equal(dayWord(3, "de"), "Tage");
});

test("an engine that cannot count units leaves the word to the caller", (t) => {
  t.mock.method(Intl, "NumberFormat", () => {
    throw new RangeError("unit");
  });
  assert.equal(dayWord(1, "en"), "");
});
