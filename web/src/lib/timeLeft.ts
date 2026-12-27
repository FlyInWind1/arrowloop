import type { TranslationKey } from './i18n.data'

export interface TimeLeft {
  unit: 'minute' | 'hour' | 'day'
  /** The count in the language's own digits and decimal mark. */
  n: string
}

/**
 * timeLeft says how long until a moment: whole minutes below an hour, hours to
 * one decimal below a day, and days to one decimal beyond. A moment already
 * reached has nothing left to say.
 */
export function timeLeft(at: string, locale: string, now: number = Date.now()): TimeLeft | undefined {
  const minutes = (Date.parse(at) - now) / 60_000
  if (!(minutes > 0)) return undefined
  const spell = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n)
  if (Math.round(minutes) < 60) return { unit: 'minute', n: spell(Math.max(1, Math.round(minutes))) }
  const hours = Math.round(minutes / 6) / 10
  if (hours < 24) return { unit: 'hour', n: spell(hours) }
  return { unit: 'day', n: spell(Math.round(minutes / 144) / 10) }
}

/**
 * nextRunLine is a job card's word on its next run, with the time left until
 * it, and empty for a job that is off or not scheduled.
 */
export function nextRunLine(
  job: { nextRun?: string; disabled: boolean },
  when: (iso: string) => string,
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string,
  locale: string,
  now: number = Date.now(),
): string {
  if (!job.nextRun || job.disabled) return ''
  const line = t('jobs.fact.next', { when: when(job.nextRun) })
  const left = timeLeft(job.nextRun, locale, now)
  if (!left) return line
  // Hard spaces, or a narrow card leaves the unit alone on a line.
  return `${line} (${t(`jobs.fact.left.${left.unit}`, { n: left.n }).replaceAll(' ', '\u00a0')})`
}
