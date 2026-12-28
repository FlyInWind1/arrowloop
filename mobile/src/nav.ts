import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { OpenConflict } from "./api";
import type { TranslationKey } from "./i18n";
import type { TileId } from "./settingsTiles";

// One stack per tab, so back from a detail returns to that tab's list and not
// to whatever was open in another tab.

/** What the overview opens without leaving its tab, so back returns to it. */
export type OverviewStack = {
  OverviewHome: undefined;
  Anomalies: { job?: string } | undefined;
  TrashAll: undefined;
};

export type JobsStack = {
  JobList: undefined;
  /** `check` runs the job's check as the screen opens. */
  JobDetail: { name: string; check?: boolean };
  /** No name means a new job. */
  JobEdit: { name?: string };
  Plan: { name: string };
  /** `job` opens that job's findings. */
  Anomalies: { job?: string } | undefined;
  /** `place` is the side's name, for the title. */
  Trash: { name: string; side: "left" | "right"; place: string };
  /** `places` names the two sides, for their buttons. */
  Dupes: { name: string; places: [string, string] };
};

export type ConflictsStack = {
  ConflictList: undefined;
  /** `places` names the two sides, for the answers at its foot. */
  ConflictCompare: { conflict: OpenConflict; places: [string, string]; noTrash?: boolean };
};

export type HistoryStack = {
  /** `mode` opens a view other than the files, such as the closed findings from Anomalies. */
  RunList: { mode?: "findings" } | undefined;
};

/** The settings and the pages they open. */
export type SettingsStack = {
  /** The settings navigation on a phone, the navigation beside its page on a wide window. */
  SettingsHome: { from?: BarPlace["tab"] } | undefined;
  /** One page of the settings, opened from the navigation on a phone. */
  SettingsPage: { tile: TileId };
  Language: undefined;
  /** What concerns every job, and the phone's run conditions. */
  Sync: undefined;
  Pairing: undefined;
};

/** A kind of storage the Targets screen offers to add. */
export type AddGroup = "cloud" | "storage" | "protocol";

/** The places off the bar, which share one tab. The one picked last is its first screen. */
export type MoreStack = SettingsStack & {
  TrashAll: undefined;
  TargetList: undefined;
  Instances: undefined;
  /** The providers of one kind, or all of them. A server includes the targets built on another. */
  TargetPick: { group?: AddGroup } | undefined;
  TargetEdit: { name?: string; provider?: string };
  VpnPick: undefined;
  /** A new VPN of `provider`, or the login of the one set up as `id`. */
  VpnEdit: { provider: string; id?: string };
  VpnWifi: { id: string };
  Anomalies: { job?: string } | undefined;
};

export type Nav<T extends Record<string, object | undefined>> = NativeStackNavigationProp<T>;

/** A place the bar holds, by the tab that shows it. */
export interface BarPlace {
  tab: "OverviewTab" | "JobsTab" | "ConflictsTab" | "HistoryTab";
  label: TranslationKey;
  glyph: string;
}

/** A place off the bar, by the first screen it opens on. */
export interface MorePlace {
  screen: "TrashAll" | "TargetList" | "Instances" | "Anomalies" | "SettingsHome";
  label: TranslationKey;
  glyph: string;
}

/** The four places on the bar. While the overview is switched off, the other three share it. */
export const BAR: BarPlace[] = [
  { tab: "OverviewTab", label: "nav.overview", glyph: "IconDashboard" },
  { tab: "JobsTab", label: "nav.jobs", glyph: "IconSync" },
  { tab: "ConflictsTab", label: "nav.conflicts", glyph: "IconConflict" },
  { tab: "HistoryTab", label: "nav.history", glyph: "IconHistory" },
];

/**
 * The places off the bar, in the web rail's order. A phone reaches them from
 * the gear in the title row, a wide window from its side bar.
 */
export const MORE: MorePlace[] = [
  { screen: "Anomalies", label: "nav.anomalies", glyph: "IconAnomalies" },
  { screen: "TrashAll", label: "nav.trash", glyph: "IconTrash" },
  { screen: "TargetList", label: "nav.targets", glyph: "IconTabStorage" },
  { screen: "Instances", label: "nav.instances", glyph: "IconServer" },
  { screen: "SettingsHome", label: "nav.settings", glyph: "IconGear" },
];

/** The places the settings start with on a phone. The findings go while their notes are switched off. */
export function settingsHead(anomalies: boolean): MorePlace[] {
  return MORE.filter((place) => place.screen === "TrashAll" || (place.screen === "Anomalies" && anomalies));
}

interface Held {
  key: string;
  name: string;
  params?: object;
  state?: unknown;
}

/**
 * The tabs with a place off the bar in front, which replaces what stood there
 * rather than piling up on it. The settings keep the tab they were opened
 * from, since that is where their back arrow leads.
 */
export function onMore(tabs: { index: number; routes: Held[] }, screen: MorePlace["screen"]): { index: number; routes: Held[] } {
  const from = tabs.routes[tabs.index]?.name;
  const first = screen === "SettingsHome" && from !== "MoreTab" ? { name: screen, params: { from } } : { name: screen };
  return {
    index: tabs.routes.findIndex((r) => r.name === "MoreTab"),
    // Handed over as a partial state, so the router fills in the rest.
    routes: tabs.routes.map((r) => (r.name === "MoreTab" ? { ...r, state: { routes: [first] } } : r)),
  };
}

/**
 * The tab the settings' back arrow leads to: the one they were opened from, or
 * the first when that is gone. A swipe opens them from the tab beside them.
 */
export function settingsOrigin(from: BarPlace["tab"] | undefined, tabs: readonly string[]): string {
  if (!from) return tabs[tabs.indexOf("MoreTab") - 1]!;
  return tabs.includes(from) ? from : tabs[0]!;
}

/** What a place on the side bar counts beside its name. */
export type RailCount = "running" | "conflicts" | "trash" | "findings";

/** A place on the side bar: a tab of its own, or a screen off the bar. */
export interface RailPlace {
  key: BarPlace["tab"] | MorePlace["screen"];
  label: TranslationKey;
  glyph: string;
  go: { tab: BarPlace["tab"] } | { more: MorePlace["screen"] };
  count?: RailCount;
  /** Stands at the foot of the bar, as Settings does on the web. */
  footer: boolean;
}

/**
 * The side bar a wide window shows instead of the bar and the gear, in the
 * web rail's order.
 */
export function railPlaces(shown: { overview: boolean; anomalies: boolean; instances: boolean }): RailPlace[] {
  const tab = (place: BarPlace, count?: RailCount): RailPlace => ({
    key: place.tab,
    label: place.label,
    glyph: place.glyph,
    go: { tab: place.tab },
    count,
    footer: false,
  });
  const more = (place: MorePlace, count?: RailCount): RailPlace => ({
    key: place.screen,
    label: place.label,
    glyph: place.glyph,
    go: { more: place.screen },
    count,
    footer: place.screen === "SettingsHome",
  });
  const bar = (name: BarPlace["tab"]) => BAR.find((b) => b.tab === name)!;
  const off = (name: MorePlace["screen"]) => MORE.find((m) => m.screen === name)!;
  return [
    ...(shown.overview ? [tab(bar("OverviewTab"))] : []),
    tab(bar("JobsTab"), "running"),
    tab(bar("ConflictsTab"), "conflicts"),
    ...(shown.anomalies ? [more(off("Anomalies"), "findings")] : []),
    more(off("TrashAll"), "trash"),
    tab(bar("HistoryTab")),
    more(off("TargetList")),
    ...(shown.instances ? [more(off("Instances"))] : []),
    more(off("SettingsHome")),
  ];
}

/** The place to light for the tab on screen and, off the bar, the screen it opened on. */
export function railCurrent(places: RailPlace[], tab: string | undefined, moreFirst: string | undefined): RailPlace["key"] | null {
  const lit = places.find((p) => ("tab" in p.go ? p.go.tab === tab : tab === "MoreTab" && p.go.more === moreFirst));
  return lit?.key ?? null;
}
