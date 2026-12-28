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
const ui = readFileSync(join(SRC, "ui.tsx"), "utf8");
const fields = readFileSync(join(SRC, "fields.tsx"), "utf8");
const card = screen.slice(screen.indexOf("function GroupCard("), screen.indexOf("function Member("));
const relayCard = screen.slice(screen.indexOf("function RelayCard("), screen.indexOf("function RelayWindow("));
const relayWindow = screen.slice(screen.indexOf("function RelayWindow("), screen.indexOf("const styles = StyleSheet.create("));
const rendered = row.slice(row.indexOf("return ("));

test("every instance of the group is a connection row with the glyph of its kind on its tile, or the logo without one", () => {
  const rows = card.match(/<ConnectionRow\b/g) ?? [];
  assert.equal(rows.length, 5, "pending, behind, this phone, the members and the away ones");
  assert.equal((card.match(/mark=\{markOf\(/g) ?? []).length, rows.length);
  assert.match(screen, /import \{ instanceKindOf, kindGlyphSvg \} from "@glimstone\/core\/kindGlyph"/);
  assert.match(card, /<SvgXml xml=\{kindGlyphSvg\(kind, MARK_SIZE\)\}/);
  assert.match(card, /const logo = <Image source=\{LOGO\}/);
  assert.match(card, /: logo;/);
  assert.doesNotMatch(card, /<Member\b/);
});

test("the vpn rows and the instance rows share one connection row", () => {
  assert.match(vpn, /<ConnectionRow\b/);
  assert.match(screen, /import \{ ConnectionRow\b[^}]*\} from "\.\.\/connectionRow"/);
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

test("Refuse and Approve stand quiet like Remove, neither filled", () => {
  const pending = card.slice(card.indexOf("group.pending.map("), card.indexOf("group.behind.length"));
  assert.doesNotMatch(pending, /tone=/);
});

test("a member's route badge takes the words and colours of the relay card's ways", () => {
  const route = card.slice(card.indexOf("const routeBadge = "), card.indexOf("\n  };\n", card.indexOf("const routeBadge = ")));
  assert.match(route, /relayViaBadges\(memberRoutes\(\[m\]\), words\)/);
  assert.match(route, /tone=\{viaTone\(via\.tone\)\}/);
  assert.match(rules, /export function viaTone\(tone: "ok" \| "active" \| "warn"\): Tone \{\s*return tone === "active" \? "accent" : tone;/);
  assert.doesNotMatch(rules + screen, /ROUTE_BADGE/);
});

test("the route leaves the line under a member for a badge after its name", () => {
  const note = rules.indexOf("export function memberNote(");
  assert.doesNotMatch(rules.slice(note, rules.indexOf("\n}\n", note)), /m\.route/);
  assert.match(card, /badges=\{routeBadge\(m\)\}/);
});

test("after its name a member shows its route alone, and this phone the word that it is this instance", () => {
  const route = card.slice(card.indexOf("const routeBadge = "), card.indexOf("\n  };\n", card.indexOf("const routeBadge = ")));
  assert.doesNotMatch(route, /kind/);
  const here = card.slice(card.indexOf("name={shownName(group.name)}"), card.indexOf("group.members.map("));
  assert.match(here, /badges=\{<Badge label=\{t\("pairing\.thisInstance"\)\} inRow \/>\}/);
  const heads = [...card.matchAll(/badges=\{([^\n]*?)\}(?= |\n|>)/g)].map((m) => m[1]);
  assert.equal(heads.length, 2, `only the members and this phone have badges after the name, not ${heads.join(", ")}`);
});

test("the kind leads the line under every instance's name", () => {
  assert.doesNotMatch(card, /badges=\{kind/);
  assert.equal((card.match(/\{stateLine\(/g) ?? []).length, 5, "pending, behind, this phone, the members and the away ones");
  const line = card.slice(card.indexOf("const stateLine = "), card.indexOf("\n  };\n", card.indexOf("const stateLine = ")));
  assert.ok(line.indexOf("<Badge label={kind} />") > 0, "the kind is a badge");
  assert.ok(line.indexOf("<Badge label={kind} />") < line.indexOf("{amiss}"), "the kind comes before what is amiss");
});

test("being in the list says paired, so no row says paired or approved", () => {
  assert.doesNotMatch(screen, /"pairing\.paired"|"pairing\.approved"/);
  assert.doesNotMatch(screen, /function Approved\(/);
});

test("the relay card shows its state at the top end of the card, level with the title, with the members' ways before it", () => {
  assert.match(relayCard, /<Section title=\{words\.title\} hue=\{5\} action=\{badges\}>/);
  const badges = relayCard.slice(relayCard.indexOf("const badges = "), relayCard.indexOf("\n  );\n", relayCard.indexOf("const badges = ")));
  const via = badges.indexOf("relayViaBadges(routes, words).map(");
  assert.ok(via > 0 && via < badges.indexOf("<Badge label={state.word} tone={state.tone} />"), "the ways come before the state");
  assert.match(badges, /<Badge key=\{via\.route\} label=\{via\.word\} tone=\{viaTone\(via\.tone\)\} \/>/);
  assert.match(relayCard, /const routes = useMemo\(\(\) => memberRoutes\(group\.members\), \[group\.members\]\);/);
  assert.equal((relayCard.match(/state\.word/g) ?? []).length, 1);
  const section = ui.slice(ui.indexOf("export function Section("), ui.indexOf("export function ListTop("));
  assert.match(section, /\{action \? <View style=\{\[styles\.notchAction/);
  assert.match(ui, /notchAction: \{\s*position: "absolute",\s*top: -11,\s*end: space\.lg,/);
});

test("the relay card says under the way whether a data limit applies, with a meter only against one", () => {
  assert.match(relayCard, /const limit = relayLimitLine\(relay\.follows \? "instance" : mode, routes, usage, words, lang\);/);
  assert.match(relayCard, /limit\.value !== undefined \? \(\s*<View style=\{styles\.limitMeter\}>\s*<Meter done=\{limit\.value\} total=\{1\} \/>/);
  const lines = relayCard.indexOf("relayWayLines(mode, words)");
  assert.ok(lines > 0 && lines < relayCard.indexOf("{limit.text}"), "the limit line follows the way's sentences");
  assert.doesNotMatch(screen, /relayUsageLine/);
});

test("the phone shows the relay the instances chose and offers no choice of its own", () => {
  assert.doesNotMatch(relayCard, /<Choice\b/);
  assert.doesNotMatch(relayCard, /words\.address\b/);
  assert.doesNotMatch(relayCard, /saveRelay\(\{ (mode|relayUrl)\b/);
  assert.match(relayCard, /relayText\(t, relay\.follows, relay\.from\)/);
  assert.match(relayCard, /<Field\s+label=\{words\.proxy\}/);
});

test("the warning about an address without TLS is a notice its cross closes for that address alone", () => {
  assert.match(screen, /import \{[^}]*\brelayPlaintextNoticeKey\b[^}]*\} from "@glimstone\/core\/relayCard"/);
  assert.match(relayCard, /<Notice id=\{relayPlaintextNoticeKey\(relay\.relayUrl\)\}>\{words\.plaintextWarning\}<\/Notice>/);
});

test("the relay card keeps how files travel, the encryption, what the relay sees and what to check in its Info & setup window", () => {
  for (const part of ["relayRoutes(", "words.routesLead", "words.e2e", "relaySees(", "relayHidden(", "relayChecks(", "relaySetupSteps("]) {
    assert.ok(!relayCard.includes(part), `${part} stays off the card`);
    assert.ok(relayWindow.includes(part), `${part} is in the window`);
  }
  const order = [
    "words.groupInfo",
    "relayWayMark(mode)",
    "relayWayTitle(",
    "words.routesLead",
    "relayRoutes(mode, words)",
    "words.e2eTitle",
    "relaySees(",
    "relayHidden(",
    "words.groupSetup",
    "relaySetupSteps(",
    "relayChecks(",
  ].map((part) => relayWindow.indexOf(part));
  assert.ok(order.every((at) => at > 0));
  assert.deepEqual([...order].sort((a, b) => a - b), order, "Info, then Setup, in the web window's order");
  assert.match(relayWindow, /<Sheet open=\{open\} title=\{relayWindowTitle\(mode, words\)\}/);
  const foot = relayCard.slice(relayCard.indexOf('labelKey="relay.checkAgain"'));
  assert.ok(foot.indexOf('labelKey="relay.more"') > 0, "Check again, then Info & setup");
});

test("the proxy field names its hint in a bubble beside its label and takes the address field's height", () => {
  const field = /<Field\s+label=\{words\.proxy\}[^>]*\/>/.exec(relayCard)?.[0] ?? "";
  assert.match(field, /hint=\{words\.proxyHint\}/);
  assert.match(field, /error=\{proxy\.error\}/);
  assert.doesNotMatch(field, /\b(multiline|short)\b/);
  assert.equal((relayCard.match(/proxyHint/g) ?? []).length, 1, "no line under the field repeats the hint");
  const shared = fields.slice(fields.indexOf("export function Field("), fields.indexOf("export function LinesField("));
  assert.match(shared, /styles\.labelRow[\s\S]*?\{label\}<\/Text>\s*\{hint \? <InfoBubble tip=\{hint\} \/> : null\}/);
});

const phraseCard = screen.slice(screen.indexOf("function FortressPhraseCard("), screen.indexOf("function Steps("));
const fortressCard = screen.slice(screen.indexOf("function FortressCard("), screen.indexOf("const STAGE_BADGE"));

test("in a fortress the phrase card holds Show phrase and Change in one row", () => {
  const at = phraseCard.indexOf("<Row");
  const row = phraseCard.slice(at, phraseCard.indexOf("</View>", at));
  assert.match(row, /label=\{text\.phraseTitle\}/);
  assert.match(row, /label=\{text\.showPhrase\}/);
  assert.match(row, /label=\{text\.change\}/);
  assert.doesNotMatch(screen, /phraseInFortress/);
  assert.doesNotMatch(fortressCard, /text\.showPhrase|text\.changePhrase|showFortressPhrase|changeFortressPhrase/);
});

test("the fortress card keeps how ArrowLoop stands and the switch for the other apps as two rows with a line between them", () => {
  const inside = fortressCard.indexOf("{fortress.phraseChanged ?");
  const standing = fortressCard.indexOf("{membership}", inside);
  const rule = fortressCard.indexOf("styles.rule", standing);
  const others = fortressCard.indexOf("label={text.showOthers}", rule);
  assert.ok(inside > 0 && standing > inside && rule > standing && others > rule);
  assert.match(fortressCard, /<Row\s+label=\{row\.label\}/);
  assert.match(fortressCard, /<Toggle label=\{text\.showOthers\} hint=\{text\.about\} value=\{showOthers\}/);
  assert.match(fortressCard, /if \(showOthers\) \{/);
});

test("the line under the switch counts the other apps and the devices they run on", async () => {
  const { othersLine, fortressTextEn } = await import("./glimstone/fortressText.ts");
  const apps = [{ instances: [{ device: "NAS" }, { device: "Laptop" }] }, { instances: [{ device: "NAS" }] }];
  assert.equal(othersLine(fortressTextEn, "en", apps), "2 more apps on 2 devices. Applies to this device only.");
  assert.equal(othersLine(fortressTextEn, "en", [{ instances: [{ device: "NAS" }] }]), "1 more app on 1 device. Applies to this device only.");
});

test("a kind only counts when it is one of ours, whatever another device calls itself", () => {
  assert.match(rules, /const KIND = new Map</);
  assert.match(rules, /KIND\.get\(deployment\)/);
});

test("an import another app has to switch on names that app, and one that is on keeps its switch", async () => {
  const { switchElsewhere, fortressTextEn } = await import("./glimstone/fortressText.ts");
  const apps = [{ id: "knightloader", name: "KnightLoader" }];
  const into = (to: string, on: boolean) => switchElsewhere(fortressTextEn, { to: [to], on, onlyAtReceiver: true }, "arrowloop", apps);
  assert.equal(into("knightloader", false), "You can only switch this on in KnightLoader.");
  assert.equal(into("knightloader", true), undefined);
  assert.equal(into("arrowloop", false), undefined);
});
