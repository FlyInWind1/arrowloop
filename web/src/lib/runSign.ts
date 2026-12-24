import type { RunMark } from '@glimstone/core/runs'
import type { Translate } from './i18n.data'

/** The sign on a run's tile, on a 40 unit square: a stroke 4.6 wide with round ends, a filled path, or both. */
export const RUN_SIGN: Record<RunMark, { line?: string; fill?: string }> = {
  ok: { line: 'M12.5 20.8l5.2 5.2 10-11.4' },
  warn: { line: 'M20 11.5v10.5', fill: 'M17.3 28.6a2.7 2.7 0 1 0 5.4 0a2.7 2.7 0 1 0-5.4 0z' },
  fail: { line: 'M14 14l12 12M26 14L14 26' },
  stopped: { fill: 'M16.5 13.5h7a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-7a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3z' },
}

/** What a run's tile says to somebody who cannot see it. */
export function runSaid(mark: RunMark, conflicts: number, t: Translate): string {
  switch (mark) {
    case 'warn':
      return t('history.conflicts', { count: conflicts })
    case 'fail':
      return t('status.failed')
    case 'stopped':
      return t('status.stopped')
    default:
      return t('history.ok')
  }
}
