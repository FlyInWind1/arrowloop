import assert from "node:assert/strict";
import { test } from "node:test";
import { runColumns } from "./runDays.ts";

const now = new Date(2026, 11, 18, 15, 0);

test("every day of the window gets a column, today last", () => {
  const columns = runColumns([], 30, now);
  assert.equal(columns.length, 30);
  assert.equal(columns[29]!.day, "2026-12-18");
  assert.equal(columns[0]!.day, "2026-11-19");
  assert.ok(columns.every((c) => c.runs === 0));
});

test("rows of several jobs on one day add up", () => {
  const columns = runColumns(
    [
      { day: "2026-12-17", runs: 3, failed: 1 },
      { day: "2026-12-17", runs: 2, failed: 0 },
      { day: "2026-12-01", runs: 9, failed: 9 },
    ],
    7,
    now,
  );
  assert.deepEqual(columns[5], { day: "2026-12-17", runs: 5, failed: 1 });
  assert.equal(columns.reduce((sum, c) => sum + c.runs, 0), 5);
});
