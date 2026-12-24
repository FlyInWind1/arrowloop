import { RUN_STRIP_LENGTH, runStripMarks, type RunMark, type StripMark } from "@glimstone/core/runs";

import type { Job, Run } from "./api";
import type { TranslationKey } from "./i18n";

export function runMark(run: Run): RunMark {
  if (run.Err) return "fail";
  if (run.Conflicts > 0) return "warn";
  if (run.Stopped) return "stopped";
  return "ok";
}

/**
 * A job's last ten runs, oldest first, padded with empty marks at the start.
 * A held run never reaches the history, so a job a brake holds right now gets
 * its held attempt as the newest mark.
 */
export function runMarks(job: Pick<Job, "recent">, held: boolean): StripMark[] {
  const marks = job.recent.slice(0, held ? RUN_STRIP_LENGTH - 1 : RUN_STRIP_LENGTH).map(runMark);
  return runStripMarks(held ? ["warn", ...marks] : marks);
}

const COUNTED: [RunMark, TranslationKey][] = [
  ["ok", "runs.stripOk"],
  ["fail", "runs.stripFailed"],
  ["warn", "runs.stripWarn"],
  ["stopped", "runs.stripStopped"],
];

/** What the strip says to TalkBack and in its bubble: the order, then each kind it holds. */
export function runMarksSaid(marks: readonly StripMark[], t: (key: TranslationKey, vars?: Record<string, string | number>) => string): string {
  const counts = COUNTED.map(([mark, key]) => [key, marks.filter((m) => m === mark).length] as const)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => t(key, { count }));
  return counts.length > 0 ? `${t("runs.strip")}: ${counts.join(", ")}` : t("status.never");
}
