import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { unlockFor } from "./unlock.ts";

const SRC = dirname(fileURLToPath(import.meta.url));

const locked = { code: "folderLocked", params: { folder: "Vault" } };

function job(runs: { Err: string; Failure?: { code: string; params?: Record<string, string> } }[], running = false) {
  return { running, recent: runs };
}

test("a job whose last run met a locked folder offers to unlock that folder", async () => {
  const asked: string[] = [];
  const unlock = unlockFor(job([{ Err: "locked", Failure: locked }]), async (folder) => {
    asked.push(folder);
  });
  assert.ok(unlock);
  await unlock();
  assert.deepEqual(asked, ["Vault"]);
});

test("a job that failed for another reason offers no unlock", () => {
  const denied = { Err: "denied", Failure: { code: "permissionDenied" } };
  assert.equal(unlockFor(job([denied]), async () => {}), undefined);
});

test("a lock from an earlier run is not offered once a later run got through", () => {
  assert.equal(unlockFor(job([{ Err: "" }, { Err: "locked", Failure: locked }]), async () => {}), undefined);
});

test("a job running again offers no unlock", () => {
  assert.equal(unlockFor(job([{ Err: "locked", Failure: locked }], true), async () => {}), undefined);
});

test("the cards and the rows of the job list offer the unlock through the bridge", () => {
  const jobs = readFileSync(join(SRC, "screens/Jobs.tsx"), "utf8");
  assert.equal(jobs.match(/<UnlockButton job=\{job\}/g)?.length, 4);
  assert.match(readFileSync(join(SRC, "unlockButton.tsx"), "utf8"), /unlockFor\(job, engine\.unlock\)/);
});

test("on a phone the card's unlock stands under the reason, where it leaves the status its width", () => {
  const jobs = readFileSync(join(SRC, "screens/Jobs.tsx"), "utf8");
  assert.match(jobs, /\{why\}\s*<UnlockButton job=\{job\} wide \/>\s*\{found\}/);
  assert.doesNotMatch(/<View style=\{styles\.foot\}>.*?\{why\}/s.exec(jobs)![0], /UnlockButton/);
});
