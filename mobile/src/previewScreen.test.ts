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

test("a preview row puts each side's word in its own column with the arrow between, then the file", () => {
  const row = between(plan, "function PlanRow(", "\nconst styles");
  const left = row.indexOf('<Lane lanes={row.lanes} side="left"');
  const way = row.indexOf("styles.way");
  const right = row.indexOf('<Lane lanes={row.lanes} side="right"');
  const file = row.indexOf("styles.file");
  assert.ok(left > 0 && left < way && way < right && right < file);
  assert.match(row, /onPress=\{onFlip\}/);
});

test("the table's heads name the two sides around the arrow instead of a state", () => {
  const table = between(plan, "<MovingList", "\nfunction PlanRow(");
  assert.doesNotMatch(table, /list\.head\.state/);
  const heads = between(table, "heads={[", "]}");
  const left = heads.indexOf("label: leftName");
  const right = heads.indexOf("label: rightName");
  const file = heads.indexOf('t("list.head.file")');
  assert.ok(left > 0 && left < right && right < file);
});
test("an arrow that cannot be turned and a conflict's sign stand in the same tile as the arrows that can", () => {
  const row = between(plan, "function PlanRow(", "\nconst styles");
  const still = row.slice(row.indexOf(") : ("));
  assert.match(still, /<GlyphTile\b/);
  assert.doesNotMatch(still, /<Glyph\b/);
});

test("each side's column says what happened there and, quieter, what the run will do there", () => {
  const lane = between(plan, "function Lane(", "\nconst styles");
  assert.match(lane, /laneWords\(/);
  assert.match(lane, /styles\.due/);
});

test("the tile is drawn like a glyph-only button, without being one", () => {
  const ui = readFileSync(join(SRC, "ui.tsx"), "utf8");
  const tile = between(ui, "export function GlyphTile(", "\n}\n");
  assert.match(tile, /buttonBox\(\{ glyphAlone: true \}\)/);
  assert.match(tile, /corners\.pill/);
  assert.doesNotMatch(tile, /Press|onPress/);
});
