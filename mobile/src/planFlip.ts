import type { Plan } from "./api";
import { toConfirm } from "../../web/src/lib/confirmDeletes.ts";
import { canFlip } from "../../web/src/lib/flip.ts";

/** Which version of a conflicted file a run keeps. */
export type Keep = "both" | "left" | "right";

export interface FlipRun {
  only?: string[];
  shown?: Record<string, { kind: string; from?: string; to?: string }>;
  flip?: string[];
  resolve?: Record<string, Keep>;
}

/**
 * What a run of the previewed plan sends once rows are turned around, left
 * out or conflicts answered: every row that runs, held to what it showed, and
 * the turned ones by name, then the answers. With nothing turned, waiting or
 * answered the plain run is enough.
 */
export function flipRun(
  plan: Plan,
  flipped: Set<string>,
  answers: Record<string, Keep> = {},
  off: Set<string> = new Set(),
): FlipRun | undefined {
  const rows = [...plan.actions, ...(plan.dirs ?? [])].filter((a) => !off.has(a.path));
  const flip = rows.filter((a) => flipped.has(a.path) && canFlip(a)).map((a) => a.path);
  const resolve: Record<string, Keep> = {};
  for (const a of plan.actions) {
    const keep = answers[a.path];
    if (a.kind === "conflict" && keep) resolve[a.path] = keep;
  }
  const answered = Object.keys(resolve).length > 0 ? { resolve } : {};
  if (flip.length === 0 && toConfirm(plan).size === 0) return answered.resolve ? answered : undefined;
  const shown: NonNullable<FlipRun["shown"]> = {};
  for (const a of rows) shown[a.path] = { kind: a.kind, from: a.from, to: a.to };
  return { only: rows.map((a) => a.path), shown, ...(flip.length > 0 ? { flip } : {}), ...answered };
}
