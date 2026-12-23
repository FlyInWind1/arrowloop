/**
 * A job's durations as Go spells them, "90s" or "1m30s", split into the number
 * and the unit a field shows. The phone reads them here too.
 */

export type DurationUnit = 'ms' | 's' | 'm' | 'h'

export const DURATION_UNITS: readonly DurationUnit[] = ['s', 'm', 'h']

/** exFAT keeps times to ten milliseconds, and daylight saving moves FAT's by an hour. */
export const TOLERANCE_UNITS: readonly DurationUnit[] = ['ms', 's', 'm', 'h']

/** The timestamp tolerance of a job that sets none, as the engine has it. */
export const MOD_WINDOW = '2s'

const MS: Record<DurationUnit, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }

/**
 * A whole number in one unit stays as it was written. Any other spelling keeps
 * its total in the largest unit that loses nothing, a bare number means
 * seconds, and a text that is no duration in these units reads as none.
 */
export function readDuration(written: string, units = DURATION_UNITS): { amount: number; unit: DurationUnit } {
  const text = written.trim().replace(/^\d+$/, '$&s')
  const found = /^(\d+(\.\d+)?(ms|[hms]))+$/.test(text) ? [...text.matchAll(/([\d.]+)(ms|[hms])/g)] : []
  const parts = found.map(([, n, unit]) => ({ n: Number(n), unit: unit as DurationUnit }))
  if (parts.some(({ unit }) => !units.includes(unit))) return { amount: 0, unit: 's' }
  const [first, ...more] = parts
  if (first && more.length === 0 && Number.isInteger(first.n)) return { amount: first.n, unit: first.unit }
  const total = Math.round(parts.reduce((sum, { n, unit }) => sum + n * MS[unit], 0))
  if (total === 0) return { amount: 0, unit: 's' }
  const unit = [...units].reverse().find((u) => total % MS[u] === 0) ?? 's'
  return { amount: Math.round(total / MS[unit]), unit }
}

/** The duration as Go spells it, empty for none. */
export function writeDuration(amount: number, unit: DurationUnit): string {
  return amount > 0 ? `${amount}${unit}` : ''
}
