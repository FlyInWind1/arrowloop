import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BAR, MORE, onMore, railCurrent, railPlaces, settingsHead, settingsOrigin } from "./nav.ts";

const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");

const ALL = { overview: true, anomalies: true, instances: true };

const keys = (shown: Parameters<typeof railPlaces>[0]) => railPlaces(shown).map((p) => p.key);

test("the side bar lists the places in the web rail's order, Settings at its foot", () => {
  assert.deepEqual(keys(ALL), [
    "OverviewTab",
    "JobsTab",
    "ConflictsTab",
    "Anomalies",
    "TrashAll",
    "HistoryTab",
    "TargetList",
    "Instances",
    "SettingsHome",
  ]);
  const foot = railPlaces(ALL).filter((p) => p.footer).map((p) => p.key);
  assert.deepEqual(foot, ["SettingsHome"]);
});

test("the side bar leaves out the overview, the findings and the instances while they are switched off", () => {
  assert.deepEqual(keys({ overview: false, anomalies: false, instances: false }), [
    "JobsTab",
    "ConflictsTab",
    "TrashAll",
    "HistoryTab",
    "TargetList",
    "SettingsHome",
  ]);
});

test("the side bar holds every place the phone has", () => {
  const rail = new Set(keys(ALL));
  for (const place of BAR) assert.ok(rail.has(place.tab), place.tab);
  for (const place of MORE) assert.ok(rail.has(place.screen), place.screen);
});

test("the side bar draws each place with the glyph and the words the phone uses", () => {
  const rail = railPlaces(ALL);
  for (const place of [...BAR.map((b) => ({ key: b.tab, ...b })), ...MORE.map((m) => ({ key: m.screen, ...m }))]) {
    const same = rail.find((r) => r.key === place.key);
    assert.equal(same?.glyph, place.glyph);
    assert.equal(same?.label, place.label);
  }
});

test("a screen off the bar carries the name its entry gives it", () => {
  for (const place of MORE) {
    const title = new RegExp(`name="${place.screen}"[^>]*title: t\\("([^"]+)"\\)`).exec(app)?.[1];
    assert.equal(title, place.label, place.screen);
  }
});

test("the side bar counts what the web rail counts", () => {
  const counted = Object.fromEntries(railPlaces(ALL).map((p) => [p.key, p.count ?? null]));
  assert.deepEqual(counted, {
    OverviewTab: null,
    JobsTab: "running",
    ConflictsTab: "conflicts",
    Anomalies: "findings",
    TrashAll: "trash",
    HistoryTab: null,
    TargetList: null,
    Instances: null,
    SettingsHome: null,
  });
});

test("a tab on the bar is lit on the side bar", () => {
  const rail = railPlaces(ALL);
  assert.equal(railCurrent(rail, "JobsTab", undefined), "JobsTab");
  assert.equal(railCurrent(rail, "HistoryTab", undefined), "HistoryTab");
});

test("a place off the bar is lit by the screen it opened on", () => {
  const rail = railPlaces(ALL);
  assert.equal(railCurrent(rail, "MoreTab", "TrashAll"), "TrashAll");
  assert.equal(railCurrent(rail, "MoreTab", "SettingsHome"), "SettingsHome");
  assert.equal(railCurrent(rail, "MoreTab", "TargetList"), "TargetList");
});

test("wherever the phone was, the side bar lights a place after the tablet turns", () => {
  const rail = railPlaces(ALL);
  for (const place of BAR) assert.notEqual(railCurrent(rail, place.tab, undefined), null);
  for (const place of MORE) assert.notEqual(railCurrent(rail, "MoreTab", place.screen), null);
});

test("each place says where it leads, a tab or a screen off the bar", () => {
  const rail = railPlaces(ALL);
  assert.deepEqual(rail.find((p) => p.key === "JobsTab")?.go, { tab: "JobsTab" });
  assert.deepEqual(rail.find((p) => p.key === "TrashAll")?.go, { more: "TrashAll" });
});

test("the settings start with the findings and the trash, which stand on no bar", () => {
  assert.deepEqual(settingsHead(true).map((p) => p.screen), ["Anomalies", "TrashAll"]);
  assert.deepEqual(settingsHead(false).map((p) => p.screen), ["TrashAll"]);
});

const TABS = {
  index: 1,
  routeNames: ["OverviewTab", "JobsTab", "MoreTab"],
  routes: [
    { key: "o", name: "OverviewTab" },
    { key: "j", name: "JobsTab", state: { index: 1, routes: [{ name: "JobList" }, { name: "JobDetail" }] } },
    { key: "m", name: "MoreTab", state: { routes: [{ name: "TargetList" }, { name: "TargetEdit" }] } },
  ],
};

test("opening a place off the bar replaces what stood there and leaves the other tabs as they were", () => {
  const next = onMore(TABS, "TrashAll");
  assert.equal(next.index, 2);
  assert.deepEqual(next.routes[2], { key: "m", name: "MoreTab", state: { routes: [{ name: "TrashAll" }] } });
  assert.deepEqual(next.routes[1], TABS.routes[1]);
});

test("the settings know the tab they were opened from", () => {
  assert.deepEqual(onMore(TABS, "SettingsHome").routes[2].state, { routes: [{ name: "SettingsHome", params: { from: "JobsTab" } }] });
  assert.deepEqual(onMore({ ...TABS, index: 2 }, "SettingsHome").routes[2].state, { routes: [{ name: "SettingsHome" }] });
});

test("the way out of the settings leads to that tab, or to the first one when it is gone", () => {
  assert.equal(settingsOrigin("JobsTab", TABS.routeNames), "JobsTab");
  assert.equal(settingsOrigin("HistoryTab", TABS.routeNames), "OverviewTab");
});

test("settings reached by a swipe lead back to the tab beside them", () => {
  assert.equal(settingsOrigin(undefined, ["OverviewTab", "JobsTab", "HistoryTab", "MoreTab"]), "HistoryTab");
});

test("the bar holds its four places and no More", () => {
  const bar = app.slice(app.indexOf("function TabBar("), app.indexOf("function firstOnMore("));
  assert.doesNotMatch(bar, /more\.title|IconMore|SettingsHome/);
  assert.doesNotMatch(app, /MoreColumn/);
});

test("the gear stands at the end of every first page's title row but the settings' own", () => {
  assert.match(app, /headerRight: first && !wide && !settings \? \(\) => <SettingsGear tabs=\{navigation\.getParent\(\)\} \/> : undefined/);
  assert.match(readFileSync(new URL("./titleBar.tsx", import.meta.url), "utf8"), /\{children\}\s*<SettingsGear tabs=\{nav\.getParent\(\)\} \/>/);
});

test("the findings and the trash opened from the settings keep the title row's back arrow", () => {
  assert.match(app, /headerBackVisible: linkedBack \? false : undefined/);
  assert.match(app, /const linkedBack = !wide && routes\[at - 1\]\?\.name === "SettingsHome" && !settingsHead\(true\)\.some\(\(place\) => place\.screen === route\.name\)/);
});

test("every page behind the settings' tiles starts with the way back to them", () => {
  for (const page of ["Instances", "Pairing", "SyncSettings", "Targets"]) {
    const source = readFileSync(new URL(`./screens/${page}.tsx`, import.meta.url), "utf8");
    assert.match(source, /<Page[^>]*>\s*<SettingsBack \/>/, page);
  }
});

test("the app opens where it was left once it is unlocked", () => {
  assert.match(app, /<NavigationContainer theme=\{navTheme\} initialState=\{place\.current\} onStateChange=\{\(at\) => \(place\.current = at\)\}>/);
});
