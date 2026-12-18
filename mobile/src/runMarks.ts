import type { Job, Run } from "./api";
import type { TranslationKey } from "./i18n";

/** How many runs a strip shows. */
export const SHOWN = 10;

export type RunMark = "ok" | "failed" | "warn" | "stopped" | "none";

function markOf(run: Run): RunMark {
  if (run.Err) return "failed";
  if (run.Conflicts > 0) return "warn";
  if (run.Stopped) return "stopped";
  return "ok";
}

/**
 * A job's last ten runs, oldest first, padded with empty marks at the start.
 * A held run never reaches the history, so a job a brake holds right now gets
 * its held attempt as the newest mark.
 */
export function runMarks(job: Pick<Job, "recent">, held: boolean): RunMark[] {
  const marks = job.recent.slice(0, held ? SHOWN - 1 : SHOWN).map(markOf);
  if (held) marks.unshift("warn");
  marks.reverse();
  return [...Array<RunMark>(SHOWN - marks.length).fill("none"), ...marks];
}

const COUNTED: [Exclude<RunMark, "none">, TranslationKey][] = [
  ["ok", "runs.stripOk"],
  ["failed", "runs.stripFailed"],
  ["warn", "runs.stripWarn"],
  ["stopped", "runs.stripStopped"],
];

/** What the strip says to TalkBack and in its bubble: the order, then each kind it holds. */
export function runMarksSaid(marks: RunMark[], t: (key: TranslationKey, vars?: Record<string, string | number>) => string): string {
  const counts = COUNTED.map(([mark, key]) => [key, marks.filter((m) => m === mark).length] as const)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => t(key, { count }));
  return counts.length > 0 ? `${t("runs.strip")}: ${counts.join(", ")}` : t("status.never");
}
