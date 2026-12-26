/** The parts of the job form a refusal can point at. */
export type Spot = "name" | "left" | "right" | "mode" | "schedule" | "quiet" | "compareBy" | "modWindow" | "reconnect" | "exclude";

/** The parts of a job's settings, each behind a tab of its own. */
export type Part = "happens" | "when" | "files" | "deleted" | "transfer";

/** The tab that holds a spot, none for one that is always in view. */
export function partOf(spot: Spot): Part | undefined {
  if (spot === "mode") return "happens";
  if (spot === "schedule" || spot === "quiet") return "when";
  if (spot === "exclude") return "files";
  if (spot === "compareBy" || spot === "modWindow" || spot === "reconnect") return "transfer";
  return undefined;
}

/**
 * The part of the form an engine refusal is about, read from what it names.
 * Most name a place, so the target side is where the rest is said.
 */
export function spotOf(message: string): Spot {
  if (/no name|jobs are both called/i.test(message)) return "name";
  if (/schedule|watch/i.test(message)) return "schedule";
  if (/\bsays mode\b/i.test(message)) return "mode";
  if (/quietPeriod/i.test(message)) return "quiet";
  if (/compareBy/i.test(message)) return "compareBy";
  if (/modWindow/i.test(message)) return "modWindow";
  if (/reconnect/i.test(message)) return "reconnect";
  if (/exclude/i.test(message)) return "exclude";
  if (/\bleft\b/i.test(message)) return "left";
  return "right";
}

/**
 * A duration as typed into a job's own field. An empty one would leave the job
 * without its value and replace what is being typed with the engine's, so a
 * job that wants none says 0s.
 */
export function durationWritten(typed: string): string {
  return typed.trim() || "0s";
}
