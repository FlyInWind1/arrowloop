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

const cards = source.slice(source.indexOf("export function OtherInstances("), source.indexOf("function StateBadge("));
const self = source.slice(source.indexOf("export function ThisInstance("), source.indexOf("function ArrowLoopMark("));

test("every instance stands on the instance card with the ArrowLoop mark, its kind and its system", () => {
  assert.match(cards, /<InstanceCard\b/);
  assert.doesNotMatch(cards, /<Section\b/);
  assert.doesNotMatch(cards, /kind=\{/);
  assert.doesNotMatch(source, /instanceKindOf/);
  assert.match(cards, /logo=\{<ArrowLoopMark \/>\}/);
  assert.match(source, /<Image source=\{MARK\}/);
  assert.match(source, /const MARK = require\("\.\.\/assets\/icon\.png"\)/);
  // An unnamed instance already goes by its kind.
  assert.match(cards, /eyebrow=\{eyebrow\(other\.name \? kind : "", other\.system\)\}/);
  assert.match(source, /\[kind, system\]\.filter\(Boolean\)\.join\(" · "\) \|\| undefined/);
});

test("the card says whether the instance answers, counts its jobs and names its version and address", () => {
  assert.match(cards, /badges=\{/);
  assert.match(source, /t\("relay\.connected"\)/);
  assert.match(source, /t\("pairing\.notReachable"\)/);
  assert.match(cards, /figures=\{other\.state === "ok" \? jobFigures\(other\.jobs \?\? \[\], t\) : undefined\}/);
  assert.match(cards, /facts=\{\[other\.version, other\.address\]\}/);
});

test("the card's foot holds one line beside Open: why the instance shows nothing, else its next run", () => {
  assert.match(cards, /actions=\{<CardFoot line=\{instanceNote\(other, t, lang\) \|\| next\(other\.jobs \?\? \[\]\)\} onOpen=\{\(\) => setOpened\(other\.id\)\} \/>\}/);
  const foot = source.slice(source.indexOf("function CardFoot("));
  assert.match(foot, /<Button label=\{t\("action\.open"\)\} labelKey="action\.open" glyph="IconEye"/);
  assert.match(source, /const \{ next \} = lastAndNext\(jobs\)/);
  assert.match(source, /t\("jobs\.fact\.next", \{ when: clock\(next, lang\) \}\)/);
});

test("the jobs and latest runs of an instance stand in the window Open opens, not on its card", () => {
  assert.doesNotMatch(cards, /<OtherJob\b/);
  assert.doesNotMatch(cards, /<LatestRuns\b/);
  const window_ = source.slice(source.indexOf("function InstanceWindow("));
  assert.match(window_, /<Sheet open title=\{instance\.name \|\| kindName\(t, instance\.deployment\)\} onClose=\{onClose\} centred>/);
  assert.match(window_, /<OtherJob key=\{job\.name\}/);
  assert.match(window_, /<LatestRuns runs=\{latestRuns\(jobs, RECENT\)\} \/>/);
  assert.match(cards, /<InstanceWindow instance=\{open\}/);
});

test("every instance card on the page is as tall as the tallest", () => {
  assert.match(cards, /<EvenHeights>/);
  const card = ui.slice(ui.indexOf("export function InstanceCard("));
  assert.match(card, /const even = useContext\(EvenCards\)/);
  assert.match(card, /minHeight: even\.tallest/);
  assert.match(card, /onLayout=\{even \? \(e\) => even\.measured\(e\.nativeEvent\.layout\.height\) : undefined\}/);
  assert.match(ui, /instanceActs: \{[^}]*marginTop: "auto"/);
});

test("the phone's instance card has the anatomy of GlimStone's", () => {
  const card = ui.slice(ui.indexOf("export function InstanceCard("));
  for (const part of ["logo", "kind", "name", "eyebrow", "badges", "facts", "figures", "hue", "children", "actions"]) {
    assert.match(card.slice(0, card.indexOf("}) {")), new RegExp(`\\b${part}\\b`), part);
  }
  assert.match(card, /<CardFill\.Provider value=\{fill\}>/);
  assert.match(card, /<SvgXml xml=\{kindGlyphSvg\(kind, KIND_GLYPH\)\}[^>]*color=\{contrastOn\(fill\)\}/);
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
  assert.match(self, /logo=\{<ArrowLoopMark \/>\}/);
  assert.match(self, /name=\{self\?\.name \|\| t\("pairing\.thisInstance"\)\}/);
  assert.match(self, /<Badge label=\{t\("pairing\.thisInstance"\)\}/);
  assert.match(self, /eyebrow=\{eyebrow\(kindName\(t, self\?\.deployment \?\? ""\), self\?\.system\)\}/);
  assert.match(self, /facts=\{\[self\?\.version\]\}/);
  assert.match(self, /figures=\{jobFigures\(jobs, t\)\}/);
});

test("Open on this instance's card leads to its jobs", () => {
  assert.match(self, /actions=\{<CardFoot line=\{next\(jobs\)\} onOpen=\{\(\) => nav\.getParent\(\)\?\.navigate\("JobsTab"\)\} \/>\}/);
});

test("this instance shows while no other instance is paired and while the others are read", () => {
  assert.match(cards, /if \(!instances \|\| instances\.length === 0\) \{\s*return \(\s*<>\s*\{lead\}\s*\{instances \? empty : \(reading\?\.\(error\) \?\? null\)\}/);
  assert.match(cards, /hue=\{firstHue \+ offset \+ i\}/);
});
