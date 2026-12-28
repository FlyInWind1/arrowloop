import type { Plan } from "./api";
import { canFlip } from "../../web/src/lib/flip.ts";

/** Which version of a conflicted file a run keeps. */
export type Keep = "both" | "left" | "right";

export interface FlipRun {
  only: string[];
  shown: Record<string, { kind: string; from?: string; to?: string }>;
  flip?: string[];
  resolve?: Record<string, Keep>;
}

/**
 * What a run of the previewed plan sends: every row that runs, held to what it
 * showed, so files changed since the preview wait for the next one, then the
 * turned rows by name and the answers to conflicts.
 */
export function flipRun(
  plan: Plan,
  flipped: Set<string>,
  answers: Map<string, Keep> = new Map(),
  off: Set<string> = new Set(),
): FlipRun {
  const rows = [...plan.actions, ...(plan.dirs ?? [])].filter((a) => !off.has(a.path));
  const flip = rows.filter((a) => flipped.has(a.path) && canFlip(a)).map((a) => a.path);
  const resolve = plan.actions.flatMap((a) => {
    const keep = answers.get(a.path);
    return a.kind === "conflict" && keep && !off.has(a.path) ? [[a.path, keep] as const] : [];
  });
  return {
    only: rows.map((a) => a.path),
    // fromEntries, since assigning to a file named __proto__ would lose it.
    shown: Object.fromEntries(rows.map((a) => [a.path, { kind: a.kind, from: a.from, to: a.to }])),
    ...(flip.length > 0 ? { flip } : {}),
    ...(resolve.length > 0 ? { resolve: Object.fromEntries(resolve) } : {}),
  };
}
