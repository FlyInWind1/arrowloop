import type { Plan } from "./api";
import { canFlip } from "../../web/src/lib/flip.ts";

export interface FlipRun {
  only: string[];
  shown: Record<string, { kind: string; from?: string; to?: string }>;
  flip: string[];
}

/**
 * What a run of the previewed plan sends once rows are turned around: every
 * row, held to what it showed, and the turned ones by name. With nothing
 * turned the plain run is enough.
 */
export function flipRun(plan: Plan, flipped: Set<string>): FlipRun | undefined {
  const rows = [...plan.actions, ...(plan.dirs ?? [])];
  const flip = rows.filter((a) => flipped.has(a.path) && canFlip(a)).map((a) => a.path);
  if (flip.length === 0) return undefined;
  const shown: FlipRun["shown"] = {};
  for (const a of rows) shown[a.path] = { kind: a.kind, from: a.from, to: a.to };
  return { only: rows.map((a) => a.path), shown, flip };
}
