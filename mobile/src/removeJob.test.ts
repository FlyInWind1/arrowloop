import assert from "node:assert/strict";
import { test } from "node:test";

import { removeJob } from "./removeJob.ts";

function engine(forget: () => Promise<void> = async () => {}) {
  const calls: string[] = [];
  let jobs = [{ name: "photos" }, { name: "music" }];
  return {
    calls,
    left: () => jobs.map((j) => j.name),
    forgetState: (name: string) => {
      calls.push(`forget ${name}`);
      return forget();
    },
    config: async () => ({ jobs }),
    writeConfig: async (config: { jobs: { name: string }[] }) => {
      calls.push("write");
      jobs = config.jobs;
    },
  };
}

test("a removed job's record goes first, while the engine still finds it through the job", async () => {
  const e = engine();
  await removeJob(e as never, "photos");
  assert.deepEqual(e.calls, ["forget photos", "write"]);
  assert.deepEqual(e.left(), ["music"]);
});

test("a job that runs right now stays", async () => {
  const busy = Object.assign(new Error("busy"), { code: "job-running" });
  const e = engine(() => Promise.reject(busy));
  await assert.rejects(removeJob(e as never, "photos"), busy);
  assert.deepEqual(e.left(), ["photos", "music"]);
});

test("a record that cannot be dropped does not keep the job", async () => {
  const e = engine(() => Promise.reject(new Error("the disk is read-only")));
  await removeJob(e as never, "photos");
  assert.deepEqual(e.left(), ["music"]);
});
