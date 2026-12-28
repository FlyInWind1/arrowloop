import type { Plan, SideVersion } from "./api";
import { canFlip } from "../../web/src/lib/flip.ts";

/** Which version of a conflicted file a run keeps. */
export type Keep = "both" | "left" | "right";

export interface FlipRun {
  only: string[];
  shown: Record<string, { kind: string; from?: string; to?: string; versions: { left?: SideVersion; right?: SideVersion } }>;
  flip?: string[];
  resolve?: Record<string, Keep>;
}

/**
 * What a run of the previewed plan sends: every row that runs, held to what it
 * showed, so files changed since the preview wait for the next one, then the
 * turned rows by name and the version each conflict keeps.
 */
export function flipRun(
  plan: Plan,
  flipped: Set<string>,
  answers: Map<string, Keep> = new Map(),
  off: Set<string> = new Set(),
): FlipRun {
  const rows = [...plan.actions, ...(plan.dirs ?? [])].filter((a) => !off.has(a.path));
  const flip = rows.filter((a) => flipped.has(a.path) && canFlip(a)).map((a) => a.path);
  const conflicts = rows.filter((a) => a.kind === "conflict");
  const resolve = conflicts.map((a) => [a.path, answers.get(a.path) ?? a.resolve ?? "both"] as const);
  return {
    only: rows.map((a) => a.path),
    // fromEntries, since assigning to a file named __proto__ would lose it.
    shown: Object.fromEntries(rows.map((a) => [a.path, { kind: a.kind, from: a.from, to: a.to, versions: { left: a.left, right: a.right } }])),
    ...(flip.length > 0 ? { flip } : {}),
    ...(resolve.length > 0 ? { resolve: Object.fromEntries(resolve) } : {}),
  };
}
