import assert from "node:assert/strict";
import { test } from "node:test";
import { formatRate, parseRate } from "../../web/src/lib/rate.ts";

test("the phone reads and writes a speed limit as the web does", () => {
  assert.deepEqual(parseRate("8M"), { kb: 8192 });
  assert.equal(formatRate(8192), "8M");
  assert.equal(formatRate(0), "");
  assert.deepEqual(parseRate("08:00,8M 23:00,off"), { timetable: "08:00,8M 23:00,off" });
});
