import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { FortressInfo } from "../../web/src/lib/fortress.ts";
import { membershipRow } from "./fortressMembership.ts";
import { de } from "./glimstone/fortressLocales/de.ts";
import { en } from "./glimstone/fortressLocales/en.ts";

const SRC = dirname(fileURLToPath(import.meta.url));
const screen = readFileSync(join(SRC, "screens", "Pairing.tsx"), "utf8");
const card = screen.slice(screen.indexOf("function FortressCard("), screen.indexOf("const STAGE_BADGE"));
const ui = readFileSync(join(SRC, "ui.tsx"), "utf8");

const standing = (over: Partial<FortressInfo>): FortressInfo => ({
  joined: false,
  steppedOut: false,
  phrase: false,
  device: "Pixel",
  defaultDevice: "Pixel",
  passwordSet: false,
  members: [],
  permissions: [],
  removed: [],
  removedHere: false,
  phraseChanged: false,
  ...over,
});

function pressed(f: FortressInfo, text = en): string[] {
  const calls: string[] = [];
  const row = membershipRow(f, text, {
    leave: () => calls.push("leave"),
    stepOut: () => calls.push("step out"),
    rejoin: () => calls.push("rejoin"),
  });
  row?.button.onPress();
  return calls;
}

test("a phone pairing put in the fortress says In and asks Really leave? before it steps out", () => {
  const row = membershipRow(standing({ joined: true }), en, { leave() {}, stepOut() {}, rejoin() {} });
  assert.equal(row?.label, "Your fortress");
  assert.deepEqual(row?.badge, { label: "In", tone: "ok" });
  assert.equal(row?.button.label, "Leave fortress");
  assert.equal(row?.button.ask, "Really leave?");
  assert.equal(row?.button.labelKey, "pairing.leave");
  assert.match(row?.hint ?? "", /^Every device ArrowLoop is paired with is in your fortress by itself/);
  assert.deepEqual(pressed(standing({ joined: true })), ["step out"]);
});

test("a phone that stepped out says so and rejoins with one press", () => {
  const row = membershipRow(standing({ steppedOut: true }), en, { leave() {}, stepOut() {}, rejoin() {} });
  assert.equal(row?.label, "Your fortress");
  assert.deepEqual(row?.badge, { label: "Stepped out", tone: "neutral" });
  assert.equal(row?.button.label, "Rejoin");
  assert.equal(row?.button.ask, undefined);
  assert.equal(row?.button.labelKey, "pairing.join");
  assert.deepEqual(pressed(standing({ steppedOut: true })), ["rejoin"]);
});

test("a fortress joined with its own words is left for good behind its question window", () => {
  const row = membershipRow(standing({ joined: true, phrase: true }), en, { leave() {}, stepOut() {}, rejoin() {} });
  assert.equal(row?.label, en.leaveRow);
  assert.equal(row?.badge, undefined);
  assert.equal(row?.button.label, en.leaveConfirm);
  assert.equal(row?.button.ask, undefined);
  assert.deepEqual(pressed(standing({ joined: true, phrase: true })), ["leave"]);
});

test("outside a fortress there is no row, since the card offers the phrase", () => {
  assert.equal(membershipRow(standing({}), en, { leave() {}, stepOut() {}, rejoin() {} }), null);
  assert.equal(membershipRow(standing({ removedHere: true }), en, { leave() {}, stepOut() {}, rejoin() {} }), null);
});

test("the row speaks German with du", () => {
  const moves = { leave() {}, stepOut() {}, rejoin() {} };
  assert.equal(membershipRow(standing({ joined: true }), de, moves)?.badge?.label, "Dabei");
  assert.equal(membershipRow(standing({ joined: true }), de, moves)?.button.ask, "Wirklich verlassen?");
  assert.equal(membershipRow(standing({ steppedOut: true }), de, moves)?.button.label, "Wieder beitreten");
});

test("the fortress card steps out and rejoins through the engine and keeps the leave window for its own words", () => {
  assert.match(card, /membershipRow\(fortress, text, \{/);
  assert.match(card, /stepOut: \(\) => move\(api\.stepOutOfFortress\)/);
  assert.match(card, /rejoin: \(\) => move\(api\.rejoinFortress\)/);
  assert.match(card, /leave,/);
  assert.match(card, /<ConfirmButton[^>]*question=\{row\.button\.ask\}/);
});

test("a stepped out phone shows the empty fortress with the hint that Rejoin brings it back", () => {
  assert.match(card, /fortress\.steppedOut[\s\S]*?text\.steppedOutTitle/);
  assert.match(card, /fill\(text\.steppedOutHint, app\)/);
});

test("the phone's confirm button asks a question of the caller's own", () => {
  assert.match(ui, /confirmLabel\(words, verb, question\)/);
});
