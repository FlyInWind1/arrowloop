import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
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

test("the card holds no field while there is no list, only the picture and the button for a new one", () => {
  const empty = at("<Empty nested");
  const button = at('labelKey="sets.new"');
  const sheet = at("<Sheet");
  assert.ok(empty < button && button < sheet);
  assert.ok(at("{Object.keys(files.lists)", empty) < button);
  assert.doesNotMatch(section.slice(0, sheet), /<Field\b/);
});

test("the name of a new list is asked for in a window", () => {
  const sheet = section.slice(at("<Sheet"), at("</Sheet>"));
  assert.match(sheet, /label=\{t\("sets\.newName"\)\}/);
  assert.match(sheet, /labelKey="sets\.add"/);
  assert.match(sheet, /disabled=\{!added\}/);
});

test("each list is a box of its own: its name with Delete at the end of that line, then its patterns", () => {
  const lists = at("{names.map(");
  const box = at("<SubCard", lists);
  const end = at("</SubCard>", box);
  const field = at("<LinesField", box);
  const button = at('end={<ConfirmButton label={t("action.delete")}', field);
  assert.ok(button < end);
  assert.doesNotMatch(section.slice(box, end), /styles\.end/);
});

const fields = readFileSync(join(SRC, "fields.tsx"), "utf8");

test("a list says above its box what goes in and how, with an example in an empty one", () => {
  const box = section.slice(at("<SubCard", at("{names.map(")), at("</SubCard>"));
  assert.match(box, /note=\{t\("sets\.patterns"\)\}/);
  assert.match(box, /placeholder=\{LIST_EXAMPLE\}/);
  assert.match(box, /hint=\{t\("sets\.patternsHint"\)\}/);
});

test("a field puts what belongs to it, such as a button, at the end of its name's line", () => {
  assert.match(fields, /end\?: ReactNode;/);
  assert.match(fields, /\{end \? <View style=\{styles\.labelEnd\}>\{end\}<\/View> : null\}/);
});

test("a field on a well takes the deeper wash, or it would vanish into the well", () => {
  assert.doesNotMatch(fields, /backgroundColor: p\.field/);
  assert.match(fields, /useFieldFill\(focused\)/);
  const fill = /export function useFieldFill\([\s\S]*?\r?\n\}\r?\n/.exec(ui)?.[0] ?? "";
  assert.match(fill, /useContext\(OnWell\)/);
  assert.match(fill, /DEEP_FIELD/);
});

test("every text field shows in its fill that it has the keyboard", () => {
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx"));
  const typed = files.filter((f) => readFileSync(join(SRC, f), "utf8").includes("<TextInput"));
  assert.ok(typed.length > 0);
  for (const file of typed) {
    const source = readFileSync(join(SRC, file), "utf8");
    assert.doesNotMatch(source, /backgroundColor: p\.field/, file);
    const inputs = source.match(/<TextInput\b/g)!.length;
    assert.equal(source.match(/\bonFocus=/g)?.length, inputs, file);
  }
  const fill = /export function useFieldFill\([\s\S]*?\r?\n\}\r?\n/.exec(ui)?.[0] ?? "";
  assert.match(fill, /FIELD_FOCUS\.dark/);
  assert.match(fill, /FIELD_FOCUS\.light/);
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

test("the confirm button keeps its word, rests grey and is as wide as what it shows", () => {
  assert.doesNotMatch(confirm, /glyphOnly/);
  assert.match(confirm, /tone = "neutral",\s+wide = false,/);
});
