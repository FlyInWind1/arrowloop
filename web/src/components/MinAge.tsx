import { Selector } from '@glimstone/react/Selector'
import { useState } from 'react'

import { NumberField } from './Field'
import { useT } from '../lib/i18n'
import { FIRST_CUSTOM, MAX_MIN_AGE, MIN_AGE_PRESETS, minAgeChoice, minAgeDays, type MinAgeChoice } from '../lib/minAge.data'

/**
 * How old a file has to be before a one-way job sends it: off, a preset, or a
 * number of days typed beside the segments.
 */
export function MinAge({ value, onChange }: { value?: number; onChange: (days: number | undefined) => void }) {
  const { t } = useT()
  const [custom, setCustom] = useState(() => minAgeChoice(value, false) === 'custom')
  const choice = minAgeChoice(value, custom)
  const items: { id: MinAgeChoice; label: string }[] = [
    { id: 'off', label: t('edit.minAge.off') },
    ...MIN_AGE_PRESETS.map((days) => ({ id: String(days) as MinAgeChoice, label: t('edit.minAge.days', { days }) })),
    { id: 'custom', label: t('edit.minAge.custom') },
  ]

  return (
    <>
      <Selector<'one', MinAgeChoice>
        value={choice}
        onChange={(next) => {
          setCustom(next === 'custom')
          onChange(minAgeDays(next, value ?? 0))
        }}
        items={items}
      />
      {choice === 'custom' && (
        <NumberField
          value={value ?? FIRST_CUSTOM}
          min={1}
          max={MAX_MIN_AGE}
          onChange={(days) => onChange(days > 0 ? days : undefined)}
          label={t('edit.minAge')}
          unit={t('edit.minAgeUnit')}
        />
      )}
    </>
  )
}
