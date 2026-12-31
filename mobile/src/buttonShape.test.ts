import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BUTTON_HEIGHT, buttonBox } from "./buttonShape.ts";

const SRC = dirname(fileURLToPath(import.meta.url));

test("a button with its glyph alone is a square as tall as the others", () => {
  assert.deepEqual(buttonBox({ glyphAlone: true }), { width: BUTTON_HEIGHT, paddingHorizontal: 0 });
  assert.deepEqual(buttonBox({ glyphAlone: true, wide: true }), { width: BUTTON_HEIGHT, paddingHorizontal: 0 });
});

test("a worded button is as wide as its words, with less padding where its row is short of room", () => {
  assert.deepEqual(buttonBox({ glyphAlone: false }), { paddingHorizontal: 16, flexGrow: undefined });
  assert.deepEqual(buttonBox({ glyphAlone: false, fit: "tight" }), { paddingHorizontal: 8, flexGrow: undefined });
});

test("only the answers of the preview and the unlock button grow along their row", () => {
  assert.equal(buttonBox({ glyphAlone: false, wide: true }).flexGrow, 1);
  const growing = sources(SRC).filter((file) => /<(Confirm)?Button\b[^>]*\swide\b/.test(readFileSync(file, "utf8")));
  assert.deepEqual(growing.map((file) => file.slice(SRC.length + 1)), ["lockScreen.tsx", join("screens", "Plan.tsx")]);
});

test("a snug row keeps its narrow buttons", () => {
  assert.deepEqual(buttonBox({ glyphAlone: true, snug: true }), { paddingHorizontal: 8, flexGrow: undefined });
});

test("a button that asks stays at least as big as it was, so the second press lands where the first one did", () => {
  const ui = readFileSync(join(SRC, "ui.tsx"), "utf8");
  assert.match(ui, /if \(!asking\) atRest\.current = \{ minWidth: width, minHeight: height \};/);
  assert.match(ui, /\.\.\.\(asking \? atRest\.current : null\)/);
});

test("More is always the glyph alone, whatever the card passes", () => {
  const menu = readFileSync(join(SRC, "CardMenu.tsx"), "utf8");
  const more = /<Button label=\{t\("more\.title"\)\}[^>]*\/>/.exec(menu)?.[0] ?? "";
  assert.match(more, /\bglyphOnly(?!=)/);
});

test("a group in a window lies flat, since the window is the card", () => {
  const ui = readFileSync(join(SRC, "ui.tsx"), "utf8");
  const sheet = ui.slice(ui.indexOf("export function Sheet({"), ui.indexOf("export function SubCard({"));
  assert.match(sheet, /<InSheet\.Provider value>\s*\{children\}/);
  const group = ui.slice(ui.indexOf("export function SubCard({"));
  assert.match(group, /const bare = theme\.flat \|\| inSheet;/);
});

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "glimstone" ? [] : sources(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

// A job card's last-run line says the job never ran, which is the job's
// status and not an empty list.
const STATUS_LINES = new Set(["jobs.historyEmpty"]);

test("every list or card that holds nothing says so as an empty state", () => {
  const plain = /<(Body|Caption)\b[^>]*>\{t\("([\w.]*(?:none|None|empty|Empty|nothing|noJobs)[\w.]*)"/g;
  const found: string[] = [];
  for (const file of [resolve(SRC, "..", "App.tsx"), ...sources(SRC)]) {
    for (const m of readFileSync(file, "utf8").matchAll(plain)) {
      if (!STATUS_LINES.has(m[2]!)) found.push(`${file.slice(SRC.length - 3)}: ${m[2]}`);
    }
  }
  assert.deepEqual(found, []);
});
