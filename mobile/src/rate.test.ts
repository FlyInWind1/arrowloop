import assert from "node:assert/strict";
import { test } from "node:test";
import { formatRate, parseRate, stepRate } from "../../web/src/lib/rate.ts";

test("the phone reads, steps and writes a speed limit as the web does", () => {
  const read = parseRate("950k");
  assert.deepEqual(read, { value: 950, unit: "K" });
  const next = stepRate({ value: 950, unit: "K" }, 1);
  assert.deepEqual(next, { value: 1, unit: "M" });
  assert.equal(formatRate(next.value, next.unit), "1M");
  assert.deepEqual(parseRate("08:00,8M 23:00,off"), { timetable: "08:00,8M 23:00,off" });
});
