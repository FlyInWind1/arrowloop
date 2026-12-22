import { settingsNavOrder, settingsNavReordered } from "@glimstone/core/settingsNav";
import type { TranslationKey } from "./i18n";

export type TileId = "general" | "look" | "sync" | "targets" | "instances" | "integrations" | "security" | "pairing" | "apps" | "info";

/**
 * A page of the settings as the web divides them. A page that is a screen of
 * its own on the phone opens that `screen`, which a wide window shows beside
 * the navigation.
 */
export interface SettingsTile {
  id: TileId;
  label: TranslationKey;
  glyph: string;
  screen?: "Sync" | "TargetList" | "Instances" | "Pairing";
}

const TILES: SettingsTile[] = [
  { id: "general", label: "settings.general", glyph: "IconTabGeneral" },
  { id: "look", label: "settings.look", glyph: "IconTabLook" },
  { id: "sync", label: "settings.sync", glyph: "IconSync", screen: "Sync" },
  { id: "targets", label: "nav.targets", glyph: "IconTabStorage", screen: "TargetList" },
  { id: "instances", label: "nav.instances", glyph: "IconServer", screen: "Instances" },
  { id: "integrations", label: "settings.integrations", glyph: "IconPlug" },
  { id: "security", label: "settings.security", glyph: "IconTabSecurity" },
  { id: "pairing", label: "settings.pairing", glyph: "IconLink", screen: "Pairing" },
  { id: "apps", label: "settings.apps", glyph: "IconTabApp" },
  { id: "info", label: "settings.info", glyph: "IconInfo" },
];

/**
 * The settings pages in the web's order. The web's Safety has no
 * phone counterpart, and the phone's own lock sits with its other permissions
 * under General.
 * Instances comes with pairing, and Integrations holds the VPNs and the
 * fortress, which comes with it too.
 */
export function settingsTiles(can: { pairable: boolean; vpn: boolean }): SettingsTile[] {
  return TILES.filter(
    (tile) =>
      ((tile.id !== "pairing" && tile.id !== "instances") || can.pairable) &&
      (tile.id !== "integrations" || can.vpn || can.pairable),
  );
}

/** The name of a page, which titles it on a phone. */
export function tileLabel(id: TileId): TranslationKey {
  return TILES.find((tile) => tile.id === id)!.label;
}

export interface SettingsGroup {
  /** A short name in sentence case, which names the group and is no heading. */
  title: TranslationKey;
  tiles: SettingsTile[];
}

// The web's groups, less the pages the phone has no counterpart for. Info
// is the last page, in a group of its own.
const GROUPS: { title: TranslationKey; ids: TileId[] }[] = [
  { title: "settings.group.app", ids: ["general", "look"] },
  { title: "settings.group.sync", ids: ["sync", "targets", "instances", "integrations"] },
  { title: "settings.group.access", ids: ["security", "pairing", "apps"] },
  { title: "settings.group.about", ids: ["info"] },
];

/** The pages under the small titles of GlimStone's settings navigation, in the order of `tiles`. */
export function settingsGroups(tiles: SettingsTile[]): SettingsGroup[] {
  return GROUPS.map((group) => ({ title: group.title, tiles: tiles.filter((tile) => group.ids.includes(tile.id)) }));
}

const navGroups = (groups: SettingsGroup[]) => groups.map((group) => ({ items: group.tiles }));

/**
 * The pages as one column of tiles in the person's order, GlimStone's
 * `settingsNavOrder()`: a page the order does not know yet goes in after the
 * page before it in the groups, and an id the groups do not have is dropped.
 */
export function orderedTiles(groups: SettingsGroup[], order: readonly string[]): SettingsTile[] {
  const byId = new Map(groups.flatMap((group) => group.tiles.map((tile) => [tile.id as string, tile] as const)));
  return settingsNavOrder(navGroups(groups), order).map((id) => byId.get(id)!);
}

/** Whether the person's order differs from the groups', which is when Reset tile order has something to do. */
export function tilesReordered(groups: SettingsGroup[], order: readonly string[]): boolean {
  return settingsNavReordered(navGroups(groups), order);
}

/** The cards of the settings pages, in the order a phone shows them. */
export type SectionId =
  | "language"
  | "integrations"
  | "fortress"
  | "security"
  | "thisPhone"
  | "root"
  | "appearance"
  | "motion"
  | "engine"
  | "backup"
  | "autoBackup"
  | "history"
  | "systemLog"
  | "server"
  | "desktop"
  | "version"
  | "components"
  | "help"
  | "about"
  | "danger";

/**
 * The page each card goes on, where the web keeps the same thing: the language
 * with the look, as on the web's Look tile, and the danger zone with what
 * concerns the app as a whole.
 */
export const SECTION_TILE: Record<SectionId, TileId> = {
  language: "look",
  integrations: "integrations",
  fortress: "integrations",
  security: "security",
  thisPhone: "general",
  root: "general",
  appearance: "look",
  motion: "look",
  engine: "general",
  backup: "general",
  autoBackup: "general",
  history: "general",
  systemLog: "general",
  server: "apps",
  desktop: "apps",
  version: "info",
  components: "info",
  help: "info",
  about: "info",
  danger: "general",
};

/** The page to show beside the navigation: the one picked last while it is offered, General otherwise. */
export function shownTile(tiles: SettingsTile[], picked: TileId | null): TileId {
  return tiles.some((tile) => tile.id === picked) ? picked! : "general";
}

/** A settings tile with cards: its height, the room at its ends, its glyph and the gap to the next. */
export const SETTINGS_TILE = { height: 48, end: 16, glyph: 20, gap: 8 } as const;

/** The settings navigation's column, 13.5rem, and the 2rem between it and the page. */
export const NAV_COLUMN = 216;
export const NAV_GAP = 32;

/**
 * How wide the page beside the navigation is, which its cards centre in. The
 * column's box takes the page's room before the list and, after it, the part
 * of the gap that the page's own room leaves.
 */
export function paneWidth(page: number): number {
  return page - NAV_COLUMN - NAV_GAP;
}
