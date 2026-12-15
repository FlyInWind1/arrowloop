import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const plan = readFileSync(join(SRC, "screens", "Plan.tsx"), "utf8");

const between = (text: string, from: string, to: string) => {
  const start = text.indexOf(from);
  assert.ok(start >= 0, `missing ${from}`);
  const end = text.indexOf(to, start);
  assert.ok(end > start, `missing ${to}`);
  return text.slice(start, end);
};

test("the preview keeps both answers for all rows and Run now above the scrolling rows", () => {
  const screen = between(plan, "export function Plan()", "\nfunction PlanRow(");
  const bar = between(screen, 'styles.bar', "<MovingList");
  assert.match(bar, /labelKey="preview\.allLeft"/);
  assert.match(bar, /labelKey="preview\.allRight"/);
  assert.match(bar, /labelKey="jobs\.runNow"/);
  const list = screen.slice(screen.indexOf("<MovingList"));
  assert.doesNotMatch(list, /jobs\.runNow|preview\.all/);
});

test("the preview's rows stand in one table with no heading card and no group per kind", () => {
  const table = between(plan, "<MovingList", "\nfunction PlanRow(");
  assert.doesNotMatch(table, /preview\.for|kindKey/);
  assert.match(table, /<ListTop /);
  assert.match(table, /<ListHead/);
});

test("a preview row reads arrow, change, then the file", () => {
  const row = between(plan, "function PlanRow(", "\nfunction Separator(");
  const way = row.indexOf("styles.way");
  const change = row.indexOf("styles.change");
  const file = row.indexOf("styles.file");
  assert.ok(way > 0 && way < change && change < file);
  assert.match(row, /onPress=\{onFlip\}/);
});
