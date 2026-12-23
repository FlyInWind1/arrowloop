import { UnitField } from '@glimstone/react/UnitField'
import { useMemo, useState } from 'react'

import { useT } from '../lib/i18n'

/**
 * The quiet period, edited as a number and a unit and stored as the Go
 * duration string the engine parses. It is how long a folder must stop
 * changing before a watched job acts, so days are not offered.
 */

export type QuietUnit = 's' | 'm' | 'h'

const UNITS: QuietUnit[] = ['s', 'm', 'h']

/**
 * A new job's quiet period. Without one, a watched job acts on the first of
 * the many events a folder copy produces; five seconds lets a file manager
 * finish writing. Clearing the field still means zero.
 */
export const DEFAULT_QUIET = '5s'

/**
 * A duration string split into a number and a unit.
 *
 * Text it cannot read comes back as zero seconds rather than an error, since
 * the box is edited character by character. A compound duration ("1m30s")
 * keeps its total in the largest unit that loses nothing (90s).
 */
export function readQuiet(value: string): { amount: number; unit: QuietUnit } {
  const text = value.trim()
  if (text === '') return { amount: 0, unit: 's' }

  const parts = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(h|m(?!s)|s)/g)]
  if (parts.length === 0) {
    // Go rejects a bare number, but whoever typed it means seconds.
    const bare = Number(text)
    if (Number.isFinite(bare) && bare >= 0) return { amount: Math.round(bare), unit: 's' }
    return { amount: 0, unit: 's' }
  }

  const seconds = parts.reduce((total, [, n, u]) => {
    const scale = u === 'h' ? 3600 : u === 'm' ? 60 : 1
    return total + Number(n) * scale
  }, 0)

  if (parts.length === 1) {
    const unit = parts[0][2] as QuietUnit
    return { amount: Math.round(Number(parts[0][1])), unit }
  }
  // Compound: keep the total, in the smallest unit that loses nothing.
  if (seconds % 3600 === 0) return { amount: seconds / 3600, unit: 'h' }
  if (seconds % 60 === 0) return { amount: seconds / 60, unit: 'm' }
  return { amount: Math.round(seconds), unit: 's' }
}

/** The duration string for a number and a unit. Zero means no quiet period. */
export function writeQuiet(amount: number, unit: QuietUnit): string {
  if (!Number.isFinite(amount) || amount <= 0) return ''
  return `${Math.round(amount)}${unit}`
}

export function QuietPeriod({
  value,
  onChange,
}: {
  value: string
  onChange: (next: string) => void
}) {
  const { t } = useT()
  return <DurationField value={value} onChange={onChange} label={t('edit.quietPeriod')} unitLabel={t('edit.quietUnit')} />
}

/** A duration edited the same way, under a name of its own. Zero writes an empty string. */
export function DurationField({
  value,
  onChange,
  label,
  unitLabel,
}: {
  value: string
  onChange: (next: string) => void
  label: string
  unitLabel: string
}) {
  const { t } = useT()
  const { amount, unit: stored } = useMemo(() => readQuiet(value), [value])
  // A field emptied to type another number writes no unit, so the one it had
  // is kept until the focus leaves.
  const [emptied, setEmptied] = useState<QuietUnit | null>(null)
  // No duration names no unit either, so the one picked first stands.
  const [picked, setPicked] = useState<QuietUnit | null>(null)
  const unit = emptied ?? (amount === 0 ? picked : null) ?? stored

  return (
    <span className="contents" onBlur={() => setEmptied(null)}>
      <UnitField<QuietUnit>
        value={amount}
        onChange={(next) => {
          setEmptied(next === 0 ? unit : null)
          onChange(writeQuiet(next, unit))
        }}
        unit={unit}
        onUnitChange={(next) => {
          setEmptied(null)
          setPicked(next)
          onChange(writeQuiet(amount, next))
        }}
        units={UNITS.map((u) => ({ value: u, label: t(`edit.quiet.${u}` as const) }))}
        aria-label={label}
        unitLabel={unitLabel}
      />
    </span>
  )
}
