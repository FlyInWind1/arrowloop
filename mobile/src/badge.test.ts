import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ui = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "ui.tsx"), "utf8");
const badge = ui.slice(ui.indexOf("export function Badge("), ui.indexOf("const SLOSH"));

test("a badge stands at the start of a column and in the middle of a row's height", () => {
  assert.match(badge, /<View style=\{styles\.badgePlace\}>/);
  assert.match(ui, /\n {2}badgePlace: \{ flexDirection: "row", alignItems: "center", flexShrink: 0 \},/);
  assert.doesNotMatch(ui, /\n {2}badge(Ground)?: \{[^}]*alignSelf/);
});
