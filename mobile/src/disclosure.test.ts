import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ui = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "ui.tsx"), "utf8");
const disclosure = /export function Disclosure\([\s\S]*?\n\}\n/.exec(ui)?.[0] ?? "";

test("a disclosure points down while shut and up while open, as the web's does", () => {
  assert.match(disclosure, /<Glyph name="IconExpand"/);
  assert.match(disclosure, /rotate: open \? "180deg" : "0deg"/);
});

test("a disclosure's arrow does not turn with the reading direction, since it points down the page", () => {
  assert.doesNotMatch(disclosure, /isRTL/);
});

test("a disclosure can carry the (i) its section had", () => {
  assert.match(disclosure, /hint \? <InfoBubble tip=\{hint\}/);
});
