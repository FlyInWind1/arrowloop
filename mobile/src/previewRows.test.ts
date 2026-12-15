import assert from "node:assert/strict";
import { test } from "node:test";
import type { Action } from "./api.ts";
import { previewRows } from "./previewRows.ts";

const reason = (code: string, side?: string) => ({ code, vars: side ? { side } : undefined, text: "" });
const version = (path: string, size = 10, mod = "2026-12-15T12:00:00Z") => ({ path, size, mod });

const fresh: Action = {
  path: "photos/new.jpg",
  kind: "copy",
  from: "right",
  to: "left",
  reason: reason("newOnSide", "right"),
  right: version("photos/new.jpg", 2048),
};
const edited: Action = {
  path: "notes.txt",
  kind: "copy",
  from: "left",
  to: "right",
  reason: reason("changedOnSide", "left"),
  left: version("notes.txt", 30, "2026-12-15T13:00:00Z"),
  right: version("notes.txt", 20, "2026-12-14T09:00:00Z"),
};
const gone: Action = {
  path: "old/list.txt",
  kind: "delete",
  to: "right",
  reason: reason("deletedOnSide", "left"),
  right: version("old/list.txt", 99),
};
const both: Action = {
  path: "both.txt",
  kind: "conflict",
  reason: reason("changedBoth"),
  left: version("both.txt", 1),
  right: version("both.txt", 2),
};

test("each row leads with its arrow and a change word, then the file and its folder", () => {
  const [row] = previewRows([fresh], new Set(), true);
  assert.equal(row!.arrow, "toLeft");
  assert.equal(row!.change, "new");
  assert.equal(row!.name, "new.jpg");
  assert.equal(row!.folder, "photos");
});

test("a file at the top of the job has no folder", () => {
  assert.equal(previewRows([edited], new Set(), true)[0]!.folder, "");
});

test("a file deleted on one side shows as deleted", () => {
  const [row] = previewRows([gone], new Set(), true);
  assert.equal(row!.change, "deleted");
  assert.equal(row!.arrow, "toRight");
});

test("conflicts come first, before the plan's own order", () => {
  const rows = previewRows([fresh, both, gone], new Set(), true);
  assert.deepEqual(
    rows.map((r) => r.action.path),
    ["both.txt", "photos/new.jpg", "old/list.txt"],
  );
  assert.equal(rows[0]!.change, "conflict");
  assert.equal(rows[0]!.turnable, false);
});

test("a turned row points back and says what it does to the file", () => {
  const [row] = previewRows([fresh], new Set([fresh.path]), true);
  assert.equal(row!.turned, true);
  assert.equal(row!.arrow, "toRight");
  assert.equal(row!.change, "trash");
  assert.deepEqual(row!.effect, { effect: "trash", side: "right" });
});

test("a turned deletion brings the file back", () => {
  const [row] = previewRows([gone], new Set([gone.path]), true);
  assert.equal(row!.arrow, "toLeft");
  assert.equal(row!.change, "restored");
});

test("a one-way job offers no row for turning and ignores a stale turn", () => {
  const [row] = previewRows([fresh], new Set([fresh.path]), false);
  assert.equal(row!.turnable, false);
  assert.equal(row!.turned, false);
  assert.equal(row!.arrow, "toLeft");
});

test("the quiet line shows the version that is carried over", () => {
  assert.deepEqual(previewRows([edited], new Set(), true)[0]!.versions, [{ side: "left", version: edited.left }]);
});

test("a deletion shows the version it takes away", () => {
  assert.deepEqual(previewRows([gone], new Set(), true)[0]!.versions, [{ side: "right", version: gone.right }]);
});

test("a conflict shows both versions", () => {
  assert.deepEqual(
    previewRows([both], new Set(), true)[0]!.versions.map((v) => v.side),
    ["left", "right"],
  );
});

test("a mirror's copy without a side in its reason still names the change", () => {
  const mirrored: Action = { path: "a.txt", kind: "copy", from: "left", to: "right", reason: reason("mirror"), left: version("a.txt") };
  const over: Action = { ...mirrored, right: version("a.txt", 3) };
  assert.equal(previewRows([mirrored], new Set(), false)[0]!.change, "new");
  assert.equal(previewRows([over], new Set(), false)[0]!.change, "changed");
});

test("a rename keeps the two names it goes between", () => {
  const renamed: Action = {
    path: "Notes.md",
    kind: "move",
    from: "Notes.md",
    to: "Notes old.md",
    side: "right",
    reason: reason("renamedOnSide", "left"),
  };
  const [row] = previewRows([renamed], new Set(), true);
  assert.equal(row!.change, "renamed");
  assert.equal(row!.way, "Notes.md → Notes old.md");
});
