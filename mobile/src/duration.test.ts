import assert from "node:assert/strict";
import { test } from "node:test";
import { dayWord } from "./duration.ts";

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
