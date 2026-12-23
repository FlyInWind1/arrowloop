import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const read = (...path: string[]) => readFileSync(join(SRC, ...path), "utf8");
const editor = read("screens", "JobEdit.tsx");
const fields = read("fields.tsx");
const backup = read("autoBackup.tsx");
const theme = read("theme.ts");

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

test("a value starts at the start of its field and a unit stands at the end, in every reading direction", () => {
  assert.match(theme, /function startAlign\(\)[^{]*\{\s+return I18nManager\.isRTL \? "right" : "left";/);
  assert.match(fields, /<TextInput[\s\S]*?\/>\s+\{unit \? <Text style=\{\[styles\.unit/);
  assert.match(fields, /^ {2}timeText: \{.*alignSelf: "flex-start"/m);
});

test("a picked unit stands at the end of its field, beside the arrow", () => {
  const choices = read("choiceRow.tsx");
  assert.match(choices, /\[styles\.value, inset \? styles\.atEnd : null\]/);
  assert.match(choices, /^ {2}atEnd: \{ alignItems: "flex-end" \},$/m);
});

test("every text field starts its value at the start edge", () => {
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx"));
  for (const file of files) {
    const source = readFileSync(join(SRC, file), "utf8");
    const inputs = source.match(/<TextInput\b/g)?.length ?? 0;
    assert.equal(source.match(/textAlign: startAlign\(\)/g)?.length ?? 0, inputs, file);
  }
});
