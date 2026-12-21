import { binned, groupWord, plainKey } from "../../web/src/lib/entryLabel.ts";
import { inTransfer } from "../../web/src/lib/inTransfer.ts";
import type { Entry, Moving, Run, Tally } from "./api";
import type { T } from "./i18n";

/** How many of a run's newest lines the sheet reads, however big the run is. */
export const PAGE = 200;

/** How many lines of one kind the sheet shows. */
export const SHOWN = 50;

type Reader = {
  runEntries: (id: number, limit?: number) => Promise<Entry[]>;
  runSummary: (id: number) => Promise<Tally>;
};

/**
 * One look at a run: its newest lines and how many of each kind it wrote.
 * An engine too old to count by kind sends the whole list instead, which the
 * groups then count themselves.
 */
export async function readPage(api: Reader, id: number): Promise<{ entries: Entry[]; kinds?: Record<string, number> }> {
  const [entries, tally] = await Promise.all([api.runEntries(id, PAGE), api.runSummary(id).catch(() => undefined)]);
  return { entries, kinds: tally?.kinds };
}

export type RunGroup = { kind: string; lines: Entry[]; total: number };

/**
 * The page's lines by kind, each group with its newest lines and its total.
 * The total comes from the counts, and on a run still going it is never less
 * than the lines already shown, since the two are read a moment apart. A kind
 * the page no longer reaches keeps its group.
 */
export function runGroups(entries: Entry[], kinds: Record<string, number> | undefined, shown = SHOWN): RunGroup[] {
  const lists = new Map<string, Entry[]>();
  for (const entry of entries) {
    const list = lists.get(entry.Kind) ?? [];
    list.push(entry);
    lists.set(entry.Kind, list);
  }
  for (const kind of Object.keys(kinds ?? {})) {
    if (!lists.has(kind)) lists.set(kind, []);
  }
  return [...lists].map(([kind, list]) => ({
    kind,
    lines: list.slice(-shown),
    total: Math.max(kinds?.[kind] ?? 0, list.length),
  }));
}

/** Every line of a run for sharing. The sheet holds only the newest, so the rest is read once somebody shares. */
export function sharedLines(api: Pick<Reader, "runEntries">, id: number): Promise<Entry[]> {
  return api.runEntries(id);
}

/** A group's heading with its total. A group without lines on the page asks the run whether its files went to the trash. */
export function groupHeading(t: T, group: RunGroup, run: Pick<Run, "NoTrash"> | null): string {
  return `${groupWord(t, group.kind, group.lines, run)} · ${group.total}`;
}

/** How many of a group's lines are shown, said as the trash's own count where the files went there. */
export function groupMore(t: T, group: RunGroup, run: Pick<Run, "NoTrash"> | null): string | null {
  if (group.total <= group.lines.length) return null;
  const shown = group.lines.length;
  if (plainKey(group.kind) === "entry.trash" && binned(group.lines, run)) {
    return t("trash.more", { total: group.total, shown });
  }
  return t("common.shownOf", { total: group.total, shown });
}

/**
 * The files a run still going has in transfer, headed with their count as a
 * kind's group is, or nothing while none is left to name.
 */
export function transferGroup(t: T, moving: readonly Moving[], entries: Entry[]): { heading: string; files: Moving[] } | null {
  const files = inTransfer(moving, entries);
  if (files.length === 0) return null;
  return { heading: `${t("history.inTransfer")} · ${files.length}`, files };
}
