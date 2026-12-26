import assert from "node:assert/strict";
import { test } from "node:test";
import type { Run } from "./api";
import { runMark } from "../../web/src/lib/runMark.ts";
import { runMarks, runMarksSaid, runNote } from "./runMarks.ts";

const run = (seen: Partial<Run>) => ({ Err: "", Conflicts: 0, ...seen }) as Run;
const t = (key: string, vars?: Record<string, string | number>) => (vars ? `${key}=${vars.count}` : key);

test("the newest run stands on the right and empty slots fill the left", () => {
  const marks = runMarks({ recent: [run({ Err: "gone" }), run({}), run({ Conflicts: 2 })] }, false);
  assert.equal(marks.length, 10);
  assert.deepEqual(marks.slice(6), ["none", "warn", "ok", "fail"]);
});

test("a held job shows its held attempt as the newest run", () => {
  const recent = Array.from({ length: 12 }, () => run({}));
  const marks = runMarks({ recent }, true);
  assert.equal(marks.length, 10);
  assert.equal(marks[9], "warn");
  assert.equal(marks.filter((m) => m === "ok").length, 9);
});

test("a run that failed is red whatever else it left behind", () => {
  assert.equal(runMark(run({ Err: "gone", Conflicts: 2, Stopped: true })), "fail");
  assert.equal(runMark(run({ Conflicts: 2, Stopped: true })), "warn");
  assert.equal(runMark(run({ Stopped: true })), "stopped");
  assert.equal(runMark(run({})), "ok");
});

test("a run whose conflicts somebody settled is as green as a clean one", () => {
  assert.equal(runMark(run({ Conflicts: 2, Undecided: 0 })), "ok");
  assert.equal(runMark(run({ Conflicts: 2, Undecided: 1 })), "warn");
});

test("the strip names each kind it holds and leaves out the ones it lacks", () => {
  const said = runMarksSaid(["none", "ok", "ok", "fail", "stopped"], t);
  assert.equal(said, "runs.strip: runs.stripOk=2, runs.stripFailed=1, runs.stripStopped=1");
  assert.equal(runMarksSaid(Array(10).fill("none"), t), "status.never");
});

test("a run in a list wears the green dot only when nothing is left to do or explain", () => {
  assert.equal(runNote(run({}), t, "en"), null);
  assert.equal(runNote(run({ Conflicts: 2, Undecided: 0 }), t, "en"), null);
  assert.deepEqual(runNote(run({ Conflicts: 2, Undecided: 1 }), t, "en"), { label: "History.conflicts=2", tone: "warn" });
  assert.deepEqual(runNote(run({ Err: "gone", Conflicts: 2 }), t, "en"), { label: "history.failed", tone: "fail" });
  assert.deepEqual(runNote(run({ Stopped: true }), t, "en"), { label: "status.stopped", tone: "neutral" });
  assert.deepEqual(runNote(run({ Running: true }), t, "en"), { label: "status.running", tone: "accent" });
});
