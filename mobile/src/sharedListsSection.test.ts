import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const screen = readFileSync(join(SRC, "screens", "SyncSettings.tsx"), "utf8");
const section = /function SharedListsSection\([\s\S]*?\r?\n\}\r?\n/.exec(screen)?.[0] ?? "";
const ui = readFileSync(join(SRC, "ui.tsx"), "utf8");
const confirm = /export function ConfirmButton\([\s\S]*?\r?\n\}\r?\n/.exec(ui)?.[0] ?? "";

const at = (marker: string, from = 0) => {
  const i = section.indexOf(marker, from);
  assert.ok(i >= 0, marker);
  return i;
};

test("the field for a new list and its button stand above the lists", () => {
  const lists = at("{names.map(");
  assert.ok(at('label={t("sets.newName")}') < lists);
  assert.ok(at('labelKey="sets.add"') < lists);
});

test("each list is a box of its own holding its patterns and a Delete that asks first", () => {
  const lists = at("{names.map(");
  const box = at("<SubCard", lists);
  const end = at("</SubCard>", box);
  for (const part of ["<LinesField", '<ConfirmButton label={t("action.delete")}']) {
    const i = at(part, box);
    assert.ok(i < end, part);
  }
});

test("a list goes on the second press, without a window that asks again", () => {
  assert.doesNotMatch(section, /Alert\.alert/);
  assert.doesNotMatch(section, /sets\.remove"/);
});

test("the confirm button asks GlimStone's question and does it on the second press", () => {
  assert.match(confirm, /confirmPress\(armed\)/);
  assert.match(confirm, /confirmLabel\(/);
  assert.match(confirm, /CONFIRM_ARMED_MS/);
  assert.match(ui, /from "@glimstone\/core\/confirmButton"/);
});

test("the confirm button shows its glyph alone until it asks, so it is no wider than it has to be", () => {
  assert.match(confirm, /glyphOnly=\{!armed\}/);
});
