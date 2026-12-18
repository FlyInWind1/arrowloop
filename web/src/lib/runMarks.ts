import { RUN_STRIP_LENGTH, type RunMark } from '../components/RunStrip'
import type { Job, Run } from './api'

export function runMark(run: Run): RunMark {
  if (run.Err) return 'fail'
  if (run.Conflicts > 0) return 'warn'
  if (run.Stopped) return 'stopped'
  return 'ok'
}

/**
 * A job's last runs for its strip, newest first. A held run never reaches the
 * history, so a job a brake holds right now gets its held attempt as the
 * newest mark.
 */
export function jobRunMarks(job: Job, held = false): RunMark[] {
  const runs = job.recent.slice(0, held ? RUN_STRIP_LENGTH - 1 : RUN_STRIP_LENGTH).map(runMark)
  return held ? ['warn', ...runs] : runs
}

/** Whether a legend over these jobs needs the grey of a stopped run. */
export function anyStopped(jobs: readonly Job[]): boolean {
  return jobs.some((job) => job.recent.slice(0, RUN_STRIP_LENGTH).some((run) => runMark(run) === 'stopped'))
}
