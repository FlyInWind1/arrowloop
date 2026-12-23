import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const read = (...path: string[]) => readFileSync(join(SRC, ...path), "utf8");
const editor = read("screens", "JobEdit.tsx");
const fields = read("fields.tsx");
const backup = read("autoBackup.tsx");

const field = (label: string) => new RegExp(`<(\\w+)\\s+label=\\{t\\("${label}"\\)\\}[\\s\\S]*?/>`).exec(editor);

test("every duration of a job picks its unit inside the field", () => {
  for (const label of ["edit.quietPeriod", "schedule.settle", "edit.reconnectPause", "engine.modWindow"]) assert.equal(field(label)?.[1], "DurationField", label);
  assert.match(editor, /<UnitField<DurationUnit>/);
});

test("how often a job runs is one field with its unit, held within the web's limits", () => {
  const every = /<UnitField<EveryUnit>[\s\S]*?\/>/.exec(editor)?.[0] ?? "";
  assert.match(every, /min=\{1\}/);
  assert.match(every, /max=\{999\}/);
  assert.doesNotMatch(editor, /<Choice<EveryUnit>/);
});

test("an emptied quiet period is written as none, and the unit in view stays for the next number", () => {
  assert.match(field("edit.quietPeriod")![0], /durationWritten\(quietPeriod\)/);
  assert.match(editor, /setKept\(next === 0 \? counted : null\)/);
});

test("the timestamp tolerance counts in milliseconds too, and an emptied one is written as none", () => {
  const tolerance = field("engine.modWindow")?.[0] ?? "";
  assert.match(tolerance, /units=\{TOLERANCE_UNITS\}/);
  assert.match(tolerance, /value=\{job\.modWindow \|\| MOD_WINDOW\}/);
  assert.match(tolerance, /durationWritten\(modWindow\)/);
});

test("picking another unit keeps the number and drops what was half typed", () => {
  const unit = /export function UnitField[\s\S]*?\n\}\n/.exec(fields)?.[0] ?? "";
  assert.match(unit, /setTyped\(null\);\s+onUnitChange\(next\);/);
});

test("the backup interval counts in days inside its field", () => {
  const interval = /<NumberField\s+label=\{words\.everyDaysShort\}[\s\S]*?\/>/.exec(backup)?.[0] ?? "";
  assert.match(interval, /unit=\{engine\.dayWord\(auto\.everyDays \?\? 1, lang\)/);
});

test("a time box is as wide as the short boxes beside it, whatever room its row has", () => {
  const style = fields.match(/^ {2}timeBox: \{(.*)\},$/m)?.[1] ?? "";
  assert.match(style, /flexGrow: 0/);
  assert.match(style, /flexBasis: 136/);
});
