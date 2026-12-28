import type { Working } from "../../web/src/lib/working";
import { own } from "../../web/src/lib/own.ts";
import type { Moving } from "./api";

/** The part of a run's progress the engine can tell a screen that opened late. */
export interface Counts<S> {
  done: number;
  total: number;
  share?: number;
  stage?: "list" | "compare";
  side?: string;
  guess?: boolean;
  kind?: string;
  comparing?: string;
  joined?: boolean;
  speed: number;
  moving: Moving[];
  rate: number;
  steps: S[];
}

/**
 * What was heard of the runs, with the engine's own counts for each run the
 * screen opened too late to count. Transfer frames come twice a second, but
 * the next count only when a file is done, which for one large file is the
 * end of the run. Counts the stream has already moved past stay as heard.
 */
export function caughtUp<S>(heard: Record<string, Counts<S>>, working: readonly Working[]): Record<string, Counts<S>> {
  const out = { ...heard };
  for (const run of working) {
    if (run.queued || run.preview) continue;
    const was = own(heard, run.job);
    if (was && !was.joined && (was.stage ?? "") === (run.stage ?? "") && was.done >= (run.done ?? 0)) continue;
    out[run.job] = {
      done: run.done ?? 0,
      total: run.total ?? 0,
      share: run.share,
      stage: run.stage,
      side: run.side,
      guess: run.guess,
      kind: run.stage ? undefined : was?.kind,
      comparing: run.stage === "compare" ? was?.comparing : undefined,
      speed: run.speed ?? was?.speed ?? 0,
      moving: was?.moving ?? [],
      rate: was?.rate ?? 0,
      steps: was?.steps ?? [],
    };
  }
  return out;
}
