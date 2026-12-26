import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { caughtUp } from "./caughtUp.ts";

const transfer = { path: "big.mkv", bytes: 100, size: 900 };

test("a run the screen joined during a transfer takes the engine's counts and keeps its transfers", () => {
  const heard = { Photos: { done: 0, total: 0, joined: true, speed: 317000, moving: [transfer], rate: 0, steps: [] } };
  const got = caughtUp(heard, [{ job: "Photos", done: 4, total: 12, speed: 320000 }]);
  assert.equal(got.Photos?.done, 4);
  assert.equal(got.Photos?.total, 12);
  assert.equal(got.Photos?.joined, undefined);
  assert.deepEqual(got.Photos?.moving, [transfer]);
  assert.equal(got.Photos?.speed, 320000);
});

test("a run the screen never heard of gets the engine's counts", () => {
  const got = caughtUp({}, [{ job: "Photos", done: 4, total: 12 }]);
  assert.deepEqual(got.Photos, { done: 4, total: 12, share: undefined, stage: undefined, side: undefined, guess: undefined, kind: undefined, comparing: undefined, speed: 0, moving: [], rate: 0, steps: [] });
});

test("a run joined inside a large file starts at the share the engine has reached", () => {
  const got = caughtUp({}, [{ job: "Photos", total: 1, share: 0.6 }]);
  assert.equal(got.Photos?.share, 0.6);
});

test("a run still reading its sides keeps the stage and side the engine names", () => {
  const got = caughtUp({}, [{ job: "Photos", stage: "list", side: "left", done: 120, guess: true }]);
  assert.equal(got.Photos?.stage, "list");
  assert.equal(got.Photos?.side, "left");
  assert.equal(got.Photos?.done, 120);
  assert.equal(got.Photos?.guess, true);
});

test("counts heard on the stream are not set back by an older answer", () => {
  const heard = { Photos: { done: 7, total: 12, speed: 0, moving: [], rate: 0, steps: [], kind: "copy" } };
  assert.deepEqual(caughtUp(heard, [{ job: "Photos", done: 5, total: 12 }]), heard);
});

test("queued runs and previews get no bar", () => {
  const got = caughtUp({}, [
    { job: "Music", queued: true },
    { job: "Photos", preview: true, stage: "list", done: 3 },
  ]);
  assert.deepEqual(got, {});
});

test("the bars ask the engine how far the runs got whenever the stream opens", () => {
  const progress = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "progress.tsx"), "utf8");
  const reopened = /\}, \(\) => \{([\s\S]*?)\n  \}\);/.exec(progress)?.[1] ?? "";
  assert.match(reopened, /api\.working\(\)/);
  assert.match(reopened, /caughtUp\(/);
});
