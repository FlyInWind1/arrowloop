import type { RunMark } from '@glimstone/core/runs'

// No React and no api types, so the phone app can share it.

interface MarkedRun {
  Err: string
  Conflicts: number
  Undecided?: number
  Stopped?: boolean
}

/** The conflicts a run left with both versions, all of them where an older engine does not say. */
export function undecided(run: MarkedRun): number {
  return run.Undecided ?? run.Conflicts
}

/** How a run went, where a conflict counts only while it is undecided. */
export function runMark(run: MarkedRun): RunMark {
  if (run.Err) return 'fail'
  if (undecided(run) > 0) return 'warn'
  if (run.Stopped) return 'stopped'
  return 'ok'
}
