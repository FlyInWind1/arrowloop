import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { TILE_IDS } from "../../web/src/lib/routes.ts";
import {
  NAV_COLUMN,
  NAV_GAP,
  SECTION_TILE,
  SETTINGS_TILE,
  orderedTiles,
  paneWidth,
  settingsGroups,
  settingsTiles,
  shownTile,
  tilesReordered,
  type SectionId,
} from "./settingsTiles.ts";

const ids = (pairable: boolean, vpn = true) => settingsTiles({ pairable, vpn }).map((tile) => tile.id);
const every = { pairable: true, vpn: true };

test("the tiles stand in the web's order, General first and Info last", () => {
  const tiles = ids(true);
  assert.equal(tiles[0], "general");
  assert.equal(tiles[1], "look");
  assert.equal(tiles.at(-1), "info");
  assert.equal(tiles.at(-2), "apps");
  const web = TILE_IDS.filter((id) => (tiles as string[]).includes(id));
  assert.deepEqual(tiles, web);
});

test("the phone offers every web tile it has something for", () => {
  assert.deepEqual(ids(true), ["general", "look", "sync", "targets", "instances", "integrations", "security", "pairing", "apps", "info"]);
});

test("an engine without the built-in VPN keeps the integrations tile for the fortress where it pairs", () => {
  assert.ok(ids(true, false).includes("integrations"));
});

test("an engine that neither pairs nor has the built-in VPN has no integrations tile", () => {
  assert.ok(!ids(false, false).includes("integrations"));
});

test("an engine that cannot be paired has no pairing tile", () => {
  assert.ok(!ids(false).includes("pairing"));
});

test("an engine that cannot be paired has no instances tile", () => {
  assert.ok(!ids(false).includes("instances"));
});

test("the tiles carry the web's words and glyphs", () => {
  const byId = Object.fromEntries(settingsTiles(every).map((tile) => [tile.id, tile]));
  assert.equal(byId.general?.label, "settings.general");
  assert.equal(byId.general?.glyph, "IconTabGeneral");
  assert.equal(byId.look?.label, "settings.look");
  assert.equal(byId.look?.glyph, "IconTabLook");
  assert.equal(byId.apps?.label, "settings.apps");
  assert.equal(byId.apps?.glyph, "IconTabApp");
  assert.equal(byId.info?.label, "settings.info");
  assert.equal(byId.info?.glyph, "IconInfo");
  assert.equal(byId.integrations?.label, "settings.integrations");
  assert.equal(byId.integrations?.glyph, "IconPlug");
});

test("sync, targets, instances and pairing show their own screens beside the tiles", () => {
  const byId = Object.fromEntries(settingsTiles(every).map((tile) => [tile.id, tile.screen]));
  assert.deepEqual(byId, {
    general: undefined,
    look: undefined,
    sync: "Sync",
    targets: "TargetList",
    instances: "Instances",
    integrations: undefined,
    security: undefined,
    pairing: "Pairing",
    apps: undefined,
    info: undefined,
  });
});

test("each card of the phone's settings page lands on the tile the web keeps it on", () => {
  const on = (tile: string) =>
    (Object.keys(SECTION_TILE) as SectionId[]).filter((section) => SECTION_TILE[section] === tile);
  assert.deepEqual(on("general"), ["thisPhone", "root", "engine", "backup", "autoBackup", "history", "systemLog", "danger"]);
  assert.deepEqual(on("look"), ["language", "appearance", "motion"]);
  assert.deepEqual(on("apps"), ["server", "desktop"]);
  assert.deepEqual(on("info"), ["version", "components", "help", "about"]);
  assert.deepEqual(on("security"), ["security"]);
  assert.deepEqual(on("integrations"), ["integrations", "fortress"]);
});

test("a tile without a screen of its own always has cards to show", () => {
  for (const tile of settingsTiles(every)) {
    if (tile.screen) continue;
    assert.ok(Object.values(SECTION_TILE).includes(tile.id), tile.id);
  }
});

test("the settings open on General", () => {
  assert.equal(shownTile(settingsTiles(every), null), "general");
});

test("a picked tile stays shown", () => {
  assert.equal(shownTile(settingsTiles(every), "apps"), "apps");
});

test("a tile that went away gives way to General", () => {
  assert.equal(shownTile(settingsTiles({ pairable: false, vpn: true }), "pairing"), "general");
});

test("the page beside the navigation gets what its column, the gap and the gutter leave", () => {
  assert.equal(paneWidth(1040), 1040 - NAV_COLUMN - NAV_GAP);
  assert.equal(NAV_COLUMN, 216);
  assert.equal(NAV_GAP, 32);
});

const titles = (can: { pairable: boolean; vpn: boolean }) => settingsGroups(settingsTiles(can)).map((g) => g.title);

test("the pages stand in the web's four groups under short titles, Info alone at the end", () => {
  const groups = settingsGroups(settingsTiles(every));
  assert.deepEqual(
    groups.map((g) => [g.title, g.tiles.map((tile) => tile.id)]),
    [
      ["settings.group.app", ["general", "look"]],
      ["settings.group.sync", ["sync", "targets", "instances", "integrations"]],
      ["settings.group.access", ["security", "pairing", "apps"]],
      ["settings.group.about", ["info"]],
    ],
  );
});

test("the groups keep every page, in the order the pages stand", () => {
  const tiles = settingsTiles(every);
  assert.deepEqual(
    settingsGroups(tiles).flatMap((g) => g.tiles),
    tiles,
  );
});

test("a group keeps only the pages that are offered", () => {
  const sync = settingsGroups(settingsTiles({ pairable: false, vpn: false })).find((g) => g.title === "settings.group.sync");
  assert.deepEqual(sync?.tiles.map((tile) => tile.id), ["sync", "targets"]);
  assert.deepEqual(titles({ pairable: false, vpn: false }), ["settings.group.app", "settings.group.sync", "settings.group.access", "settings.group.about"]);
});

const column = (order: string[], can = every) => orderedTiles(settingsGroups(settingsTiles(can)), order).map((tile) => tile.id);

test("without an order of their own the tiles stand in the groups' order", () => {
  assert.deepEqual(column([]), ["general", "look", "sync", "targets", "instances", "integrations", "security", "pairing", "apps", "info"]);
  assert.equal(tilesReordered(settingsGroups(settingsTiles(every)), []), false);
});

test("the tiles follow the person's order", () => {
  const order = ["info", "general", "look", "sync", "targets", "instances", "integrations", "security", "pairing", "apps"];
  assert.deepEqual(column(order), order);
  assert.equal(tilesReordered(settingsGroups(settingsTiles(every)), order), true);
});

test("a page the order does not know goes in after the page before it in the groups", () => {
  assert.deepEqual(column(["look", "general", "sync", "targets", "apps", "info"]), [
    "look",
    "general",
    "sync",
    "targets",
    "instances",
    "integrations",
    "security",
    "pairing",
    "apps",
    "info",
  ]);
});

test("a page that is not offered drops out of the order", () => {
  const can = { pairable: false, vpn: true };
  assert.deepEqual(column(["pairing", "info", "general"], can), ["info", "general", "look", "sync", "targets", "integrations", "security", "apps"]);
});

test("an order that only repeats the groups' is no order of its own", () => {
  const groups = settingsGroups(settingsTiles(every));
  assert.equal(tilesReordered(groups, ["general", "look", "sync"]), false);
});

test("a settings tile has GlimStone's size: 48 high, 16 at its ends, 8 to the next", () => {
  const css = readFileSync(createRequire(import.meta.url).resolve("@glimstone/core/tokens.css"), "utf8");
  const rule = (selector: string) => {
    const at = css.indexOf(`  ${selector} {`);
    return css.slice(at, css.indexOf("}", at));
  };
  const px = (value: string) => {
    const space = /var\(--space-(\d+)\)/.exec(value);
    if (space) return Number(/([\d.]+)rem/.exec(css.match(new RegExp(`--space-${space[1]}: ([^;]+);`))![1]!)![1]) * 16;
    return Number(/([\d.]+)rem/.exec(value)![1]) * 16;
  };
  const tile = rule(".glim-settings-tile");
  assert.equal(SETTINGS_TILE.height, px(/min-height: ([^;]+);/.exec(tile)![1]!));
  assert.equal(SETTINGS_TILE.end, px(/padding-inline: ([^;]+);/.exec(tile)![1]!));
  assert.equal(SETTINGS_TILE.gap, px(/gap: ([^;]+);/.exec(rule(".glim-settings-tiles"))![1]!));
  assert.equal(SETTINGS_TILE.glyph, 20);
});