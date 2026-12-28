import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(SRC, "otherInstances.tsx"), "utf8");
const page = readFileSync(join(SRC, "screens", "Instances.tsx"), "utf8");
const ui = readFileSync(join(SRC, "ui.tsx"), "utf8");

const api = readFileSync(join(SRC, "api.ts"), "utf8");
const overview = readFileSync(join(SRC, "screens", "Overview.tsx"), "utf8");
const tile = readFileSync(join(SRC, "runTile.tsx"), "utf8");

const cards = source.slice(source.indexOf("export function OtherInstances("), source.indexOf("function StateBadge("));
const self = source.slice(source.indexOf("export function ThisInstance("), source.indexOf("function ArrowLoopMark("));

test("every instance stands on the instance card with the ArrowLoop mark, its kind and its system", () => {
  assert.match(cards, /<InstanceCard\b/);
  assert.doesNotMatch(cards, /kind=\{/);
  assert.doesNotMatch(source, /instanceKindOf/);
  assert.match(cards, /logo=\{ArrowLoopMark\}/);
  // An unnamed instance already goes by its kind.
  assert.match(cards, /eyebrow=\{other\.name \? kind : undefined\}\s*system=\{other\.system\}/);
  assert.doesNotMatch(source, /join\(" · "\)/);
});

test("the card says whether the instance answers, counts its jobs and names its version and address", () => {
  assert.match(cards, /badges=\{/);
  assert.match(source, /t\("relay\.connected"\)/);
  assert.match(source, /<Badge label=\{t\("relay\.connected"\)\} tone="ok" \/>/);
  // An instance that does not answer is no fault, whatever the reason.
  assert.match(source, /<Badge label=\{t\("pairing\.notReachable"\)\} tone="neutral" \/>/);
  assert.match(cards, /figures=\{other\.state === "ok" \? jobFigures\(other\.jobs \?\? \[\], t\) : undefined\}/);
  assert.match(cards, /facts=\{\[other\.version, other\.address\]\}/);
});

test("the card's foot holds one line beside Open: why the instance shows nothing, else its next run", () => {
  assert.match(cards, /note=\{instanceNote\(other, t, lang\) \|\| next\(other\.jobs \?\? \[\]\)\}\s*onOpen=\{other\.state === "locked" \? undefined : \(\) => void openInstance\(other\)\}\s*text=\{text\}/);
  assert.match(cards, /const text = componentText\(lang\)\.instanceCard;/);
  assert.doesNotMatch(source, /CardFoot/);
  assert.match(source, /const \{ next \} = lastAndNext\(jobs\)/);
  assert.match(source, /t\("jobs\.fact\.next", \{ when: clock\(next, lang\) \}\)/);
});

test("the jobs of an instance unfold on its card, and the phone keeps which are unfolded", () => {
  assert.match(source, /const UNFOLDED = "arrowloop\.unfoldedInstances";/);
  assert.match(cards, /const \[unfolded, toggle\] = useKeptSet\(UNFOLDED\);/);
  assert.match(cards, /<Disclosure label=\{t\("nav\.jobs"\)\} open=\{unfolded\.has\(other\.id\)\} onToggle=\{\(\) => toggle\(other\.id\)\}>/);
  assert.match(cards, /<OtherJob key=\{job\.name\} instance=\{other\} job=\{job\} onChanged=\{load\} \/>/);
});

test("an instance without jobs, or that does not answer, has nothing to unfold", () => {
  assert.match(cards, /const jobs = other\.state === "ok" \? \(other\.jobs \?\? \[\]\) : \[\];/);
  assert.match(cards, /\{jobs\.length > 0 \? \(/);
});

test("the latest runs of an instance stand in the window Open opens, not on its card", () => {
  assert.doesNotMatch(cards, /<LatestRuns\b/);
  const window_ = source.slice(source.indexOf("function InstanceWindow("));
  assert.match(window_, /<Sheet open title=\{instance\.name \|\| kindName\(t, instance\.deployment\)\} onClose=\{onClose\} centred>/);
  assert.match(window_, /<OtherJob key=\{job\.name\}/);
  assert.match(window_, /<LatestRuns runs=\{latestRuns\(jobs, RECENT\)\} \/>/);
  assert.match(cards, /<InstanceWindow instance=\{open\}/);
});

test("each of the latest runs has the tile and the line the browser shows", () => {
  const runs = source.slice(source.indexOf("function LatestRuns("));
  assert.match(runs, /<RunTile run=\{run\} \/>/);
  assert.match(runs, /failed\(run\) \? failureLine\(run\.Err, run\.Failure, t, lang\)/);
  assert.doesNotMatch(runs, /<Badge/);
});

test("Open on an answering instance shows its whole interface in the phone's window", () => {
  const open = cards.slice(cards.indexOf("async function openInstance("), cards.indexOf("const others = "));
  assert.match(open, /if \(other\.state === "ok"\)/);
  assert.match(open, /const \{ path \} = await api\.instanceWindow\(other\.id\);/);
  assert.match(open, /await engine\.openRemote\(path \+ lookFragment\(\{ theme: scheme, oled, lang \}\), t\("instances\.remoteTitle", \{ name: other\.name \|\| kindName\(t, other\.deployment\) \}\), t\("common\.close"\)\);\s*return;/);
  assert.match(api, /instanceWindow: \(id: string\) => call<\{ path: string \}>\(`\/api\/remote\/\$\{name\(id\)\}\/window`, \{ method: "POST" \}\)/);
});

test("an instance whose window does not open shows its jobs with the reason", () => {
  const open = cards.slice(cards.indexOf("async function openInstance("), cards.indexOf("const others = "));
  assert.match(open, /catch \(e\) \{\s*setRefused\(openFailure\(e, t\)\);\s*\}\s*\}\s*setOpened\(other\.id\);/);
  assert.match(source, /e\.code === "instanceTooOld"\) return t\("instances\.tooOld"\)/);
  assert.match(source, /e\.code === "instanceNeedsSignin"\) return t\("instances\.needsSignin"\)/);
  const window_ = source.slice(source.indexOf("function InstanceWindow("));
  assert.match(window_, /const note = refused \|\| instanceNote\(instance, t, lang\);/);
});

test("an instance that asks for a password says so and leads to where this phone gets one", () => {
  assert.match(source, /if \(state === "locked"\) return <Badge label=\{t\("instances\.locked"\)\} tone="warn" \/>;/);
  assert.match(source, /if \(other\.state === "locked"\) return t\("instances\.needsSignin"\);/);
  assert.match(cards, /actions=\{other\.state === "locked" \? <SetPassword \/> : undefined\}/);
  const button = source.slice(source.indexOf("function SetPassword("), source.indexOf("export function ThisInstance("));
  assert.match(button, /nav\.navigate\("SettingsPage", \{ tile: "security" \}\)/);
  const window_ = source.slice(source.indexOf("function InstanceWindow("));
  assert.match(window_, /note === t\("instances\.needsSignin"\) \? <SetPassword \/> : null/);
});

test("an instance card is as tall as what it holds", () => {
  assert.doesNotMatch(source, /EvenHeights|uneven/);
  const card = ui.slice(ui.indexOf("export function InstanceCard("));
  assert.doesNotMatch(card, /minHeight: even|onLayout=\{even/);
});

test("the logo stands in one colour on a strip of the accent as tall as its card", () => {
  const card = ui.slice(ui.indexOf("export function InstanceCard("), ui.indexOf("export function Mono("));
  assert.match(card, /style=\{\[styles\.instanceStrip, \{ backgroundColor: fill \}\]\}>\s*<Logo color=\{contrastOn\(fill\)\} \/>/);
  assert.match(ui, /\n {2}instance: \{ flexDirection: "row", overflow: "hidden"/);
  assert.match(source, /<G fill=\{color\} stroke=\{color\}/);
  assert.doesNotMatch(source, /icon\.png/);
});

test("the foot of a card without rows stands under its figures, beside the logo, as on the web", () => {
  const card = ui.slice(ui.indexOf("export function InstanceCard("), ui.indexOf("export function Mono("));
  assert.match(card, /\{children\}\s*\{acts\}\s*<\/View>/);
});

test("an instance card is never wider than GlimStone's 32rem", () => {
  assert.match(ui, /\n {2}instance: \{[^}]*maxWidth: 512[^}]*\}/);
});

test("the instances stand together in one card with its title in the notch", () => {
  assert.match(cards, /<Section title=\{t\("nav\.instances"\)\} hint=\{[^}]*t\("instances\.hint"\)[^}]*\} hue=\{firstHue\}>/);
  assert.doesNotMatch(cards, /<InfoBubble/);
});

test("inside that card an instance is a group on the raised surface, whose buttons stand off it", () => {
  const card = ui.slice(ui.indexOf("export function InstanceCard("), ui.indexOf("export function Mono("));
  assert.match(card, /flat \? null : \{ backgroundColor: p\.surface2 \}/);
  assert.match(card, /<OnWell\.Provider value=\{!flat\}>/);
  assert.doesNotMatch(card, /useArrival|styles\.cardRoom/);
});

test("the phone's instance card has the anatomy of GlimStone's", () => {
  const card = ui.slice(ui.indexOf("export function InstanceCard("));
  const head = card.slice(0, card.indexOf("}) {"));
  for (const part of ["logo", "name", "eyebrow", "system", "badges", "facts", "figures", "note", "onOpen", "text", "hue", "children", "actions"]) {
    assert.match(head, new RegExp(`\\b${part}\\b`), part);
  }
  assert.doesNotMatch(head, /^\s*kind\b/m);
  assert.doesNotMatch(ui, /kindGlyphSvg/);
  assert.match(card, /styles\.instanceStrip, \{ backgroundColor: fill \}/);
  assert.match(card, /const brow = instanceEyebrow\(eyebrow, system\);/);
  assert.match(ui, /eyebrow: \{ fontSize: text\.meta, fontWeight: "500" \},/);
  // The foot: the note first, the card's own buttons, then Open last.
  assert.match(card, /\{note \? <View style=\{styles\.instanceNote\}><Caption>\{note\}<\/Caption><\/View> : null\}\s*\{actions\}\s*\{onOpen \? <Button label=\{text\.open\} labelKey="open" onPress=\{onOpen\} \/> : null\}/);
});

test("a failed read of the paired instances keeps the ones read before", () => {
  const hook = source.slice(source.indexOf("export function useOtherInstances("));
  const load = hook.slice(hook.indexOf("api.instances().then("), hook.indexOf("}, []);"));
  assert.doesNotMatch(load, /setInstances\(\[\]\)/);
  assert.match(load, /\(e: Error\) => setError\(e\.message\)/);
});

test("the instances page says why it has no answer rather than that nothing is paired", () => {
  assert.match(page, /reading=\{\(reason\) =>/);
  assert.match(page, /title=\{t\("history\.working"\)\} detail=\{reason \|\| undefined\}/);
});

test("the engine's answers carry the system and the version each instance runs", () => {
  const other = api.slice(api.indexOf("export interface OtherInstance"));
  assert.match(other.slice(0, other.indexOf("}")), /system\?: string;/);
  assert.match(other.slice(0, other.indexOf("}")), /version\?: string;/);
  assert.match(api, /buildVersions: \(\) => call<\{ arrowloop: string; deployment\?: string; system\?: string \} & Built>\("\/api\/versions"\)/);
});

test("this instance stands first on the instances page, with the ArrowLoop mark, its name, kind, system, version and jobs", () => {
  assert.match(page, /lead=\{<ThisInstance hue=\{0\} \/>\}/);
  assert.match(self, /<InstanceCard\b/);
  assert.match(self, /logo=\{ArrowLoopMark\}/);
  assert.match(self, /name=\{self\?\.name \|\| kind \|\| t\("pairing\.thisInstance"\)\}/);
  assert.match(self, /eyebrow=\{self\?\.name \? kind : undefined\}\s*system=\{self\?\.system\}/);
  assert.match(self, /facts=\{\[self\?\.version\]\}/);
  assert.match(self, /figures=\{jobFigures\(jobs, t\)\}/);
});

test("this instance's card says This instance in grey, also while the instance has no name", () => {
  assert.match(self, /badges=\{self \? <Badge label=\{t\("pairing\.thisInstance"\)\} tone="neutral" \/> : undefined\}/);
});

test("Open on this instance's card leads to its jobs", () => {
  assert.match(self, /note=\{next\(jobs\)\}\s*onOpen=\{\(\) => nav\.getParent\(\)\?\.navigate\("JobsTab"\)\}\s*text=\{componentText\(lang\)\.instanceCard\}/);
});

test("this instance shows while no other instance is paired and while the others are read", () => {
  assert.match(cards, /const others = instances \?\? \[\];/);
  assert.match(cards, /\{lead\}\s*\{others\.map\(/);
  assert.match(cards, /\{instances\?\.length === 0 \? empty : null\}\s*\{instances \? null : reading\?\.\(error\)\}/);
  assert.match(cards, /hue=\{firstHue \+ 1 \+ i\}/);
});

test("the overview sums the paired instances up and leaves their cards to the Instances screen", () => {
  assert.doesNotMatch(overview, /<OtherInstances\b/);
  const summary = overview.slice(overview.indexOf("function InstanceSummary("));
  assert.match(summary, /if \(!instances\?\.length\) return null;/);
  assert.match(summary, /t\("instances\.connected", \{ count: connected, total: instances\.length \}\)/);
  assert.match(summary, /instanceNote\(other, t, lang\)/);
  assert.match(summary, /navigate\("MoreTab", \{ screen: "Instances" \}\)/);
});

test("a run's tile is a tint of its state with the sign in that colour, in the corner of the shape setting", () => {
  assert.match(tile, /\{ backgroundColor: softOn\(ink\) \}/);
  assert.match(tile, /corners\.control/);
  assert.doesNotMatch(tile, /Solid/);
});
