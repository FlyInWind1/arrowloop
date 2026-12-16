import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const rules = readFileSync(join(SRC, "pairing.ts"), "utf8");
const screen = readFileSync(join(SRC, "screens", "Pairing.tsx"), "utf8");
const member = screen.slice(screen.indexOf("function Member("), screen.indexOf("function WaitRow("));
const card = screen.slice(screen.indexOf("function GroupCard("), screen.indexOf("function Approved("));

test("every instance of the group starts with the app's mark", () => {
  assert.match(member, /<Image source=\{LOGO\}/);
  assert.doesNotMatch(card, /glyph=\{GLYPH/);
  assert.doesNotMatch(card, /<Member[^>]*glyph=/);
});

test("each route has a badge of its own colour", () => {
  const tones = ["lan", "yggdrasil", "relay"].map((route) => rules.match(new RegExp(`${route}: \\{ tone: "(\\w+)"`))?.[1]);
  assert.ok(tones.every(Boolean), `tones ${tones.join(", ")}`);
  assert.equal(new Set(tones).size, 3);
});

test("the route leaves the line under a member for a badge at the end of its row", () => {
  const note = rules.indexOf("export function memberNote(");
  assert.doesNotMatch(rules.slice(note, rules.indexOf("\n}\n", note)), /m\.route/);
  const badges = member.indexOf("{badges}");
  assert.ok(badges > member.indexOf("{children}"), "the badges come after what can be done about the member");
  assert.match(card, /badges=\{memberBadges\(m\)\}/);
});
