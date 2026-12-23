/** The parts of the job form a refusal can point at. */
export type Spot = "name" | "left" | "right" | "schedule" | "quiet" | "compareBy" | "modWindow" | "reconnect" | "exclude";

/** The parts of the job screen under its job card, each opening on its own. */
export type Fold = "what" | "files" | "conflicts" | "timing" | "transfer" | "connection" | "brakes" | "usual";

/** Every part open, as for a saved job, or every part shut, as for a new one. */
export function foldsAt(open: boolean): Record<Fold, boolean> {
  return { what: open, files: open, conflicts: open, timing: open, transfer: open, connection: open, brakes: open, usual: open };
}

/** The part a refusal opens before it points at the spot, none for a spot always in view. */
export function foldOf(spot: Spot): Fold | undefined {
  if (spot === "exclude") return "what";
  if (spot === "compareBy" || spot === "modWindow") return "files";
  if (spot === "quiet") return "timing";
  if (spot === "reconnect") return "transfer";
  return undefined;
}

/**
 * The part of the form an engine refusal is about, read from what it names.
 * Most name a place, so the target side is where the rest is said.
 */
export function spotOf(message: string): Spot {
  if (/schedule|watch/i.test(message)) return "schedule";
  if (/quietPeriod/i.test(message)) return "quiet";
  if (/compareBy/i.test(message)) return "compareBy";
  if (/modWindow/i.test(message)) return "modWindow";
  if (/reconnect/i.test(message)) return "reconnect";
  if (/exclude/i.test(message)) return "exclude";
  if (/no name/i.test(message)) return "name";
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
