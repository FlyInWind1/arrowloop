import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Plan } from "./api.ts";
import { flipRun } from "./planFlip.ts";

const SRC = dirname(fileURLToPath(import.meta.url));

const reason = (code: string, side?: string) => ({ code, vars: side ? { side } : undefined, text: "" });

const version = (size: number) => ({ path: "both.txt", size, mod: "2027-03-01T03:00:00Z" });
const none = { left: undefined, right: undefined };

const plan: Plan = {
  actions: [
    { path: "new.txt", kind: "copy", from: "right", to: "left", reason: reason("newOnSide", "right"), right: version(4) },
    { path: "both.txt", kind: "conflict", reason: reason("changedBoth"), left: version(5), right: version(6), resolve: "right" },
  ],
  dirs: [{ path: "photos", kind: "mkdir", to: "left", reason: reason("dirNewOnSide", "right") }],
  unchanged: 0,
  agreed: 0,
};

const rows = {
  only: ["new.txt", "both.txt", "photos"],
  shown: {
    "new.txt": { kind: "copy", from: "right", to: "left", versions: { left: undefined, right: version(4) } },
    "both.txt": { kind: "conflict", from: undefined, to: undefined, versions: { left: version(5), right: version(6) } },
    photos: { kind: "mkdir", from: undefined, to: "left", versions: none },
  },
  resolve: { "both.txt": "right" },
};

test("a run from the preview keeps to the actions, the files and the winner it showed", () => {
  assert.deepEqual(flipRun(plan, new Set()), rows);
});

test("a conflict cannot be turned around", () => {
  assert.deepEqual(flipRun(plan, new Set(["both.txt"])), rows);
});

test("a turned row is named, and every row is held to what it showed", () => {
  assert.deepEqual(flipRun(plan, new Set(["new.txt"])), { ...rows, flip: ["new.txt"] });
});

test("a conflict's answer goes with the run", () => {
  assert.deepEqual(flipRun(plan, new Set(), new Map([["both.txt", "left"]])), { ...rows, resolve: { "both.txt": "left" } });
});

test("an answer and a turned row go together", () => {
  assert.deepEqual(flipRun(plan, new Set(["new.txt"]), new Map([["both.txt", "both"]])).resolve, { "both.txt": "both" });
});

test("a conflict without an answer keeps both, as its row shows", () => {
  const bare: Plan = { ...plan, actions: [{ path: "both.txt", kind: "conflict", reason: reason("changedBoth") }] };
  assert.deepEqual(flipRun(bare, new Set()).resolve, { "both.txt": "both" });
});

test("an answer for a row that is not a conflict is not sent", () => {
  assert.deepEqual(flipRun(plan, new Set(), new Map([["new.txt", "left"]])), rows);
});

test("a file can have a name JavaScript keeps for itself", () => {
  const odd: Plan = { ...plan, actions: [{ path: "__proto__", kind: "conflict", reason: reason("changedBoth") }], dirs: [] };
  const sent = JSON.stringify(flipRun(odd, new Set(), new Map([["__proto__", "left"]])));
  assert.equal(sent, '{"only":["__proto__"],"shown":{"__proto__":{"kind":"conflict","versions":{}}},"resolve":{"__proto__":"left"}}');
});

test("a conflict in the preview is answered on the ground it shares with its row, without an outline", () => {
  const screen = readFileSync(join(SRC, "screens/Plan.tsx"), "utf8");
  const frame = screen.slice(screen.indexOf("function ConflictFrame"));
  assert.match(screen, /<ConflictFrame\b[\s\S]*?\{line\}\s*<\/ConflictFrame>/);
  assert.match(frame, /\{children\}/);
  assert.match(frame, /onPress=\{\(\) => onKeep\(value\)\}/);
  assert.match(frame, /t\("conflict\.keepSide", \{ side: sideOf\("left"\) \}\)/);
  assert.match(frame, /t\("conflict\.answerBoth"\)/);
  assert.match(frame, /backgroundColor/);
  assert.doesNotMatch(frame.slice(0, frame.indexOf("\n}\n")), /border/);
});

test("the preview offers a turn per row and one side for all", () => {
  const screen = readFileSync(join(SRC, "screens/Plan.tsx"), "utf8");
  assert.match(screen, /t\("preview\.flip", \{ path: actionName\(action\) \}\)/);
  assert.match(screen, /labelKey="preview\.allLeft"/);
  assert.match(screen, /labelKey="preview\.allRight"/);
  assert.match(screen, /api\.run\(job, flipRun\(plan, flipped, answers, off\)\)/);
});

const asking: Plan = {
  actions: [
    { path: "new.txt", kind: "copy", from: "left", to: "right", reason: reason("newOnSide", "left") },
    { path: "gone.txt", kind: "delete", to: "right", reason: reason("deletedOnSide", "left"), right: { path: "gone.txt", size: 1, mod: "" } },
  ],
  dirs: [{ path: "emptied", kind: "rmdir", to: "right", reason: reason("dirDeletedOnSide", "left") }],
  unchanged: 0,
  agreed: 0,
  confirmDeletes: true,
};

test("deletions left unticked stay out of the run, which names every other row", () => {
  const sent = flipRun(asking, new Set(), new Map(), new Set(["gone.txt", "emptied"]));
  assert.deepEqual(sent, { only: ["new.txt"], shown: { "new.txt": { kind: "copy", from: "left", to: "right", versions: none } } });
});

test("a ticked deletion is named with what it showed, so it runs", () => {
  const sent = flipRun(asking, new Set(), new Map(), new Set(["emptied"]));
  assert.deepEqual(sent.only, ["new.txt", "gone.txt"]);
  assert.deepEqual(sent.shown["gone.txt"], {
    kind: "delete",
    from: undefined,
    to: "right",
    versions: { left: undefined, right: { path: "gone.txt", size: 1, mod: "" } },
  });
});

test("a row left out is missing from the run, and a conflict left out sends no answer", () => {
  assert.deepEqual(flipRun(plan, new Set(), new Map([["both.txt", "left"]]), new Set(["new.txt", "both.txt"])), {
    only: ["photos"],
    shown: { photos: { kind: "mkdir", from: undefined, to: "left", versions: none } },
  });
});
