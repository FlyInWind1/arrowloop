import assert from "node:assert/strict";
import { test } from "node:test";
import { backupSlots, nextBackup } from "./backupPlan.ts";

const now = new Date(2026, 11, 18, 15, 0);

test("the next backup follows the newest copy by the days set, at the time set", () => {
  const next = nextBackup(new Date(2026, 11, 17, 3, 0), 3, "03:00", now);
  assert.deepEqual(next, new Date(2026, 11, 20, 3, 0));
});

test("a backup whose day has passed waits for the next time the clock comes round", () => {
  assert.deepEqual(nextBackup(new Date(2026, 11, 10, 3, 0), 1, "03:00", now), new Date(2026, 11, 19, 3, 0));
  assert.deepEqual(nextBackup(null, 7, "18:30", now), new Date(2026, 11, 18, 18, 30));
});

test("a long keep is scaled into the bar", () => {
  assert.deepEqual(backupSlots(4, 7), { slots: 7, filled: 4 });
  assert.deepEqual(backupSlots(9, 7), { slots: 7, filled: 7 });
  assert.deepEqual(backupSlots(50, 100), { slots: 30, filled: 15 });
});
