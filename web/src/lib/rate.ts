/** Kilobytes or megabytes a second, as rclone's K and M suffixes say. */
export type RateUnit = 'K' | 'M'

/** A speed limit as a stepper shows it. A value of zero is no limit. */
export interface Rate {
  value: number
  unit: RateUnit
}

const KB_STEP = 50
const KB_PER_MB = 1000

/**
 * Reads an rclone bandwidth limit. A timetable, a limit split by direction or
 * anything else a stepper cannot show comes back as written.
 */
export function parseRate(text: string): Rate | { timetable: string } {
  const s = text.trim()
  if (s === '' || s.toLowerCase() === 'off') return { value: 0, unit: 'K' }
  const m = /^(\d+(?:\.\d+)?)([kKmM]?)$/.exec(s)
  if (!m) return { timetable: s }
  const value = Number(m[1])
  if (value === 0) return { value: 0, unit: 'K' }
  return { value, unit: m[2].toUpperCase() === 'M' ? 'M' : 'K' }
}

/** The limit as rclone reads it, empty for no limit. */
export function formatRate(value: number, unit: RateUnit): string {
  return value > 0 ? `${value}${unit}` : ''
}

/**
 * The next limit up or down: in 50 KB/s below a megabyte and in whole MB/s
 * from there. Going down stops at the smallest step rather than turning into
 * no limit, which would be the opposite of slower.
 */
export function stepRate(rate: Rate, direction: 1 | -1): Rate {
  const kb = rate.unit === 'M' ? Math.round(rate.value * KB_PER_MB) : rate.value
  if (direction > 0) {
    if (kb >= KB_PER_MB) return { value: Math.floor(kb / KB_PER_MB) + 1, unit: 'M' }
    const next = (Math.floor(kb / KB_STEP) + 1) * KB_STEP
    return next >= KB_PER_MB ? { value: 1, unit: 'M' } : { value: next, unit: 'K' }
  }
  if (kb > KB_PER_MB) return { value: Math.ceil(kb / KB_PER_MB) - 1, unit: 'M' }
  const next = (Math.ceil(kb / KB_STEP) - 1) * KB_STEP
  return next < KB_STEP ? { value: kb, unit: 'K' } : { value: next, unit: 'K' }
}
