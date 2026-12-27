import assert from "node:assert/strict";
import { test } from "node:test";
import { listRuns } from "./listRuns.ts";

const idle = { ready: 2, running: 0, paused: false, settingsLoaded: true };
const ids = (state: typeof idle) => listRuns(state).map((b) => b.id);

test("stop all takes the place of run all while a job runs", () => {
  assert.deepEqual(ids(idle), ["automatic", "runAll"]);
  assert.deepEqual(ids({ ...idle, running: 1 }), ["automatic", "stopAll"]);
});

test("run all stays in its place but is off when no job is ready", () => {
  const run = listRuns({ ...idle, ready: 0 })[1];
  assert.equal(run.id, "runAll");
  assert.equal(run.disabled, true);
});

test("automatic runs read as paused or running", () => {
  const [going] = listRuns(idle);
  const [paused, run] = listRuns({ ...idle, paused: true });
  assert.equal(going.spoken, "automatic.pause");
  assert.equal(paused.spoken, "automatic.resume");
  assert.notEqual(paused.glyph, run.glyph);
});

test("the automatic switch waits for the engine's settings", () => {
  assert.equal(listRuns({ ...idle, settingsLoaded: false })[0].disabled, true);
});
