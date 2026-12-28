import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const read = (...path: string[]) => readFileSync(join(SRC, ...path), "utf8");
const ui = read("ui.tsx");
const jobs = read("screens", "Jobs.tsx");
const overview = read("screens", "Overview.tsx");
const backup = read("autoBackup.tsx");

test("a long card title gives way to the (i) beside it", () => {
  assert.match(ui, /\n {2}notchText: \{[^}]*flexShrink: 1/);
  assert.match(ui, /maxWidth: "90%"/);
});

test("a card's button takes a line of its own before it squeezes the words beside it", () => {
  assert.match(jobs, /\n {2}foot: \{[^}]*flexWrap: "wrap"[^}]*justifyContent: "flex-end"/);
  assert.match(jobs, /\n {2}footText: \{ flexGrow: 1, flexShrink: 1, flexBasis: 120, minWidth: 0/);
  assert.match(ui, /\n {2}instanceNote: \{ flexGrow: 1, flexShrink: 1, flexBasis: 112, minWidth: 0 \}/);
});

test("a target's state goes under its name when the two do not fit on one line", () => {
  assert.match(overview, /<CardHead wrap mark=/);
  assert.match(ui, /\n {2}cardHeadWrap: \{ flexWrap: "wrap" \}/);
  assert.match(ui, /\n {2}cardHeadNamed: \{ flexGrow: 1, flexBasis: 120 \}/);
});

test("the backup's times keep the whole line on a phone", () => {
  assert.match(backup, /style=\{\[styles\.status, wide \? null : styles\.statusTall\]\}/);
  assert.match(backup, /\n {2}statusTall: \{ flexDirection: "column", alignItems: "stretch" \}/);
});

test("an answer for every conflict fits its button and says what becomes of the other version", () => {
  const all = read("screens", "Conflicts.tsx").match(/shown\.length > 1 \? \(([\s\S]*?)\) : null\}/)?.[1] ?? "";
  assert.match(all, /const label = keep === "both" \? t\("conflicts\.allBoth"\) : t\("conflict\.keepSide"/);
  assert.match(all, /<Caption>\{otherVersionText\(t, single\.noTrash\)\}<\/Caption>/);
});

test("where a job keeps no trash, no answer to a conflict promises one and a side asks first", () => {
  const list = read("screens", "Conflicts.tsx");
  assert.equal(list.match(/conflict\.otherToTrash/g)?.length, 2);
  assert.match(list, /\{job\?\.noTrash \? null : <Caption>\{t\("conflict\.otherToTrash"\)\}<\/Caption>\}/);
  assert.match(list, /\{single && !single\.noTrash \? <Caption>\{t\("conflict\.otherToTrash"\)\}<\/Caption> : null\}/);
  assert.match(list, /job\?\.noTrash \? \(\s*<ConfirmButton\b[^>]*verb="overwrite"/);
  assert.match(read("screens", "ConflictCompare.tsx"), /noTrash && keep !== "both" \? \(\s*<ConfirmButton\b[^>]*verb="overwrite"/);
});
