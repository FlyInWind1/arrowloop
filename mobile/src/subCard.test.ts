import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ui = readFileSync(join(import.meta.dirname, "ui.tsx"), "utf8");
const card = ui.slice(ui.indexOf("export function SubCard("), ui.indexOf("export function InstanceCard("));

test("a group's title is a plain line inside it, whatever the layout", () => {
  assert.match(card, /styles\.subTitle, \{ color: p\.text \}/);
  assert.doesNotMatch(card, /notch|accent|contrastOn/i);
});

test("only the default layout fills a group", () => {
  assert.match(card, /bare \? \[styles\.sub, .*\] : \[styles\.sub, styles\.subFilled, \{ backgroundColor: p\.surface2/);
});
