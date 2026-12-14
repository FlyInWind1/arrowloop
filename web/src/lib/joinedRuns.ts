import type { RunEvent } from './api'
import type { Working } from './working'

const counted = (run: Working) => !run.queued && !run.preview

/**
 * The progress of the runs a page opened too late to hear counted, from the
 * engine's own record. During one large transfer the next count comes only
 * when the file is done, so without this the bar would wait for the end of the
 * run. A run the stream already counts keeps what it heard.
 */
export function joinedRuns(progress: Record<string, RunEvent>, working: readonly Working[]): Record<string, RunEvent> {
  const next = { ...progress }
  for (const run of working.filter(counted)) {
    next[run.job] ??= {
      job: run.job,
      phase: 'progress',
      done: run.done ?? 0,
      total: run.total ?? 0,
      stage: run.stage,
      side: run.side,
      guess: run.guess,
    }
  }
  return next
}

/** The speed the engine last measured for each run that moves anything. */
export function engineSpeeds(working: readonly Working[]): Record<string, number> {
  return Object.fromEntries(working.filter((run) => counted(run) && run.speed).map((run) => [run.job, run.speed!]))
}
