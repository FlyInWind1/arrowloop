import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Plan } from "./api.ts";
import { flipRun } from "./planFlip.ts";

const SRC = dirname(fileURLToPath(import.meta.url));

const reason = (code: string, side?: string) => ({ code, vars: side ? { side } : undefined, text: "" });

const plan: Plan = {
  actions: [
    { path: "new.txt", kind: "copy", from: "right", to: "left", reason: reason("newOnSide", "right") },
    { path: "both.txt", kind: "conflict", reason: reason("changedBoth") },
  ],
  dirs: [{ path: "photos", kind: "mkdir", to: "left", reason: reason("dirNewOnSide", "right") }],
  unchanged: 0,
  agreed: 0,
};

test("a plan with nothing turned around runs as it always did", () => {
  assert.equal(flipRun(plan, new Set()), undefined);
});

test("a conflict cannot be turned around", () => {
  assert.equal(flipRun(plan, new Set(["both.txt"])), undefined);
});

test("a turned row is named, and every row is held to what it showed", () => {
  assert.deepEqual(flipRun(plan, new Set(["new.txt"])), {
    only: ["new.txt", "both.txt", "photos"],
    shown: {
      "new.txt": { kind: "copy", from: "right", to: "left" },
      "both.txt": { kind: "conflict", from: undefined, to: undefined },
      photos: { kind: "mkdir", from: undefined, to: "left" },
    },
    flip: ["new.txt"],
  });
});

test("the preview offers a turn per row and one side for all", () => {
  const screen = readFileSync(join(SRC, "screens/Plan.tsx"), "utf8");
  assert.match(screen, /t\("preview\.flip", \{ path: actionName\(action\) \}\)/);
  assert.match(screen, /labelKey="preview\.allLeft"/);
  assert.match(screen, /labelKey="preview\.allRight"/);
  assert.match(screen, /api\.run\(job, flipRun\(plan, flipped\)\)/);
});
