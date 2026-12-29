import { statusSummaryView, type StatusSummaryTone, type StatusSummaryView } from "@glimstone/core/statusSummary";
import { needsSomebody, type Finding } from "../../web/src/lib/anomalies.ts";
import type { Headline } from "../../web/src/lib/overviewHead";
import type { TranslationKey } from "./i18n";

/** Where a need is taken care of: a tab of the bar, or a screen of the overview's own stack. */
export type NeedPlace = { tab: "JobsTab" | "ConflictsTab" } | { screen: "Anomalies" };

/** A tile's colour: the three that want something, and the two of a calm head. */
export type TileTone = "fail" | "warn" | "info" | "ok" | "neutral";

/** One count, or one moment, at the size of the head. */
export interface SummaryTile {
  tone: TileTone;
  label: string;
  count?: number;
  /** Text in the number's place, such as a time. */
  figure?: string;
  /** What the tile's link says, or its quiet line when it leads nowhere. */
  note: string;
  noteKey?: TranslationKey;
  onPress?: () => void;
}

/**
 * How many findings wait for somebody and how many only note something, as
 * headOf takes them. Switching the notes off hides only the latter.
 */
export function countFindings(findings: Finding[], notesOn: boolean): { held: number; notes: number } {
  const held = findings.filter(needsSomebody).length;
  return { held, notes: notesOn ? findings.length - held : 0 };
}

/**
 * The top of the overview as GlimStone's status summary has it: the tone of
 * its one sentence and only the counts that want something, each with the
 * button that opens where it is taken care of. A failed run is red and
 * outweighs what merely waits. The same counts come as tiles, the findings
 * in the info tone since they only ask for a look; with nothing waiting the
 * tiles say how many jobs are in order and when the last run ended.
 */
export function overviewSummary(
  {
    headline,
    failing,
    conflicts,
    findings,
    notesOn = true,
    jobs = 0,
    last,
  }: {
    headline: Headline;
    /** Jobs whose newest run failed. */
    failing: number;
    conflicts: number;
    /** The findings that wait for a look. */
    findings: number;
    /** Off, the findings lead to the job list, since the Anomalies screen has no place in the menu then. */
    notesOn?: boolean;
    jobs?: number;
    /** When the newest run ended, as its time and its day. */
    last?: { time: string; day: string };
  },
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string,
  go: (place: NeedPlace) => void,
): Omit<StatusSummaryView<string>, "tiles"> & { tiles: SummaryTile[] } {
  const tone: StatusSummaryTone = headline === "needs" ? (failing > 0 ? "fail" : "warn") : "ok";
  const open = (place: NeedPlace, key: TranslationKey) => ({ label: t(key), labelKey: key, onClick: () => go(place) });
  const counted = [
    { count: failing, label: t("status.failed"), tone: "fail" as const, action: open({ tab: "JobsTab" }, "overview.need.show") },
    { count: conflicts, label: t("nav.conflicts"), action: open({ tab: "ConflictsTab" }, "overview.need.resolve") },
    { count: findings, label: t("nav.anomalies"), action: notesOn ? open({ screen: "Anomalies" }, "overview.need.review") : open({ tab: "JobsTab" }, "overview.need.show") },
  ];
  const view = statusSummaryView<string>(tone, counted);
  const tileTones: TileTone[] = ["fail", "warn", "info"];
  const waiting = counted
    .map((need, index): SummaryTile => ({
      tone: tileTones[index]!,
      label: need.label,
      count: need.count,
      note: need.action.label,
      noteKey: need.action.labelKey,
      onPress: need.action.onClick,
    }))
    .filter((tile) => tile.count);
  if (waiting.length > 0) return { ...view, tiles: waiting };
  const calm: SummaryTile[] = [
    { tone: "ok", label: t("overview.inOrder"), count: jobs, note: t("overview.need.show"), noteKey: "overview.need.show", onPress: () => go({ tab: "JobsTab" }) },
  ];
  if (last) calm.push({ tone: "neutral", label: t("list.head.lastRun"), figure: last.time, note: t("overview.noErrors", { day: last.day }) });
  return { ...view, tiles: calm };
}
