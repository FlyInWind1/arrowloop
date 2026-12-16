import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const rules = readFileSync(join(SRC, "pairing.ts"), "utf8");
const screen = readFileSync(join(SRC, "screens", "Pairing.tsx"), "utf8");
const row = readFileSync(join(SRC, "connectionRow.tsx"), "utf8");
const vpn = readFileSync(join(SRC, "vpnSection.tsx"), "utf8");
const card = screen.slice(screen.indexOf("function GroupCard("), screen.indexOf("function Approved("));
const rendered = row.slice(row.indexOf("return ("));

test("every instance of the group is a connection row with the app's mark on its tile", () => {
  const rows = card.match(/<ConnectionRow\b/g) ?? [];
  assert.equal(rows.length, 5, "pending, behind, this phone, the members and the away ones");
  assert.equal((card.match(/mark=\{logo\}/g) ?? []).length, rows.length);
  assert.match(card, /const logo = <Image source=\{LOGO\}/);
  assert.doesNotMatch(card, /<Member\b/);
});

test("the vpn rows and the instance rows share one connection row", () => {
  assert.match(vpn, /<ConnectionRow\b/);
  assert.match(screen, /import \{ ConnectionRow \} from "\.\.\/connectionRow"/);
});

test("a connection row's head holds the name and then its badges, its foot what it says and then its buttons", () => {
  const head = rendered.indexOf("styles.head");
  const foot = rendered.indexOf("styles.foot");
  assert.ok(head > rendered.indexOf("styles.tile"), "the tile comes first");
  assert.ok(head < rendered.indexOf("{name}") && rendered.indexOf("{name}") < rendered.indexOf("{badges}"));
  assert.ok(rendered.indexOf("{badges}") < foot);
  assert.ok(foot < rendered.indexOf("{children}") && rendered.indexOf("{children}") < rendered.indexOf("{actions}"));
});

test("each instance but this phone ends its row with Remove, after Refuse and Approve for a pending one", () => {
  const here = card.slice(card.indexOf("name={shownName(group.name)}"), card.indexOf("group.members.map("));
  assert.doesNotMatch(here, /actions=/);
  assert.equal((card.match(/actions=\{remove\(m\.id, m\.name\)\}/g) ?? []).length, 3, "behind, members and away");
  const pending = card.slice(card.indexOf("group.pending.map("), card.indexOf("group.behind.length"));
  assert.ok(pending.indexOf('"pairing.refuse"') < pending.indexOf('"pairing.approve"'));
  assert.ok(pending.indexOf("actions=") < pending.indexOf('"pairing.refuse"'));
});

test("each route has a badge of its own colour", () => {
  const tones = ["lan", "yggdrasil", "relay"].map((route) => rules.match(new RegExp(`${route}: \\{ tone: "(\\w+)"`))?.[1]);
  assert.ok(tones.every(Boolean), `tones ${tones.join(", ")}`);
  assert.equal(new Set(tones).size, 3);
});

test("the route leaves the line under a member for a badge after its name", () => {
  const note = rules.indexOf("export function memberNote(");
  assert.doesNotMatch(rules.slice(note, rules.indexOf("\n}\n", note)), /m\.route/);
  assert.match(card, /badges=\{memberBadges\(m\)\}/);
});
