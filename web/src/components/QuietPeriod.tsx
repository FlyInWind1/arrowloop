import { UnitField } from '@glimstone/react/UnitField'
import { useMemo, useState } from 'react'

import { DURATION_UNITS, readDuration, writeDuration, type DurationUnit } from '../lib/duration'
import { useT } from '../lib/i18n'

/**
 * A new job's quiet period. Without one, a watched job acts on the first of
 * the many events a folder copy produces; five seconds lets a file manager
 * finish writing. Clearing the field still means zero.
 */
export const DEFAULT_QUIET = '5s'

/** How long a folder must stop changing before a watched job acts, so days are not offered. */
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

/** A duration as a number and the unit it counts in. Zero writes an empty string. */
export function DurationField({
  value,
  onChange,
  label,
  unitLabel,
  units = DURATION_UNITS,
}: {
  value: string
  onChange: (next: string) => void
  label: string
  unitLabel: string
  units?: readonly DurationUnit[]
}) {
  const { t } = useT()
  const { amount, unit: stored } = useMemo(() => readDuration(value, units), [value, units])
  // A field emptied to type another number writes no unit, so the one it had
  // is kept until the focus leaves.
  const [emptied, setEmptied] = useState<DurationUnit | null>(null)
  // No duration names no unit either, so the one picked first stands.
  const [picked, setPicked] = useState<DurationUnit | null>(null)
  const unit = emptied ?? (amount === 0 ? picked : null) ?? stored

  return (
    <span className="contents" onBlur={() => setEmptied(null)}>
      <UnitField<DurationUnit>
        value={amount}
        onChange={(next) => {
          setEmptied(next === 0 ? unit : null)
          onChange(writeDuration(next, unit))
        }}
        unit={unit}
        onUnitChange={(next) => {
          setEmptied(null)
          setPicked(next)
          onChange(writeDuration(amount, next))
        }}
        units={units.map((u) => ({ value: u, label: t(`edit.quiet.${u}` as const) }))}
        aria-label={label}
        unitLabel={unitLabel}
      />
    </span>
  )
}
