import { NumberField } from '@glimstone/react/NumberField'

import { FieldRow } from './Field'
import { PartGroup } from './JobParts'
import { ToggleRow } from './ToggleRow'
import { globalBrakes } from '../lib/anomalies'
import type { RawJob } from '../lib/api'
import { useT } from '../lib/i18n'
import { wholeNumber } from '../pages/settings/rows'

const BRAKES: {
  setting: 'brakePercent' | 'changePercent' | 'brakeFloor'
  label: 'engine.brakePercent' | 'engine.changePercent' | 'engine.brakeFloor'
  hint: 'engine.brakePercentHint' | 'engine.changePercentHint' | 'engine.brakeFloorHint'
  max: number
  /** A share in per cent, which a zero switches off. */
  share?: boolean
}[] = [
  { setting: 'brakePercent', label: 'engine.brakePercent', hint: 'engine.brakePercentHint', max: 100, share: true },
  { setting: 'changePercent', label: 'engine.changePercent', hint: 'engine.changePercentHint', max: 100, share: true },
  { setting: 'brakeFloor', label: 'engine.brakeFloor', hint: 'engine.brakeFloorHint', max: 100000 },
]

/**
 * What keeps a run of this job from doing too much: the brakes that hold a run
 * and the switch that lets deletions wait for a tick. They work whether or not
 * the anomaly notes are on.
 */
export function JobBrakes({
  job,
  defaults,
  patch,
}: {
  job: RawJob
  /** What a new job starts with, for a job that says nothing itself. */
  defaults?: Partial<RawJob>
  patch: (next: Partial<RawJob>) => void
}) {
  const { t } = useT()
  const usual = globalBrakes(defaults)
  return (
    <PartGroup title={t('job.brakes')} data-new="job-brakes">
      {BRAKES.map(({ setting, label, hint, max, share }) => {
        const value = job[setting] ?? usual[setting]
        // The engine leaves a brake on deletions out while they wait to be confirmed.
        const rests = setting === 'brakePercent' && (job.confirmDeletes ?? false)
        return (
          <FieldRow
            key={setting}
            label={t(label)}
            short
            hint={t(hint)}
            aside={share && value === 0 ? t('engine.off') : undefined}
            rests={rests ? t('engine.brakeRests', { option: t('job.confirmDeletes') }) : undefined}
          >
            <NumberField
              value={value}
              min={0}
              max={max}
              aria-label={t(label)}
              unit={share ? '%' : undefined}
              disabled={rests}
              onChange={(e) => {
                const v = wholeNumber(e.currentTarget.value)
                if (v !== null) patch({ [setting]: v })
              }}
            />
          </FieldRow>
        )
      })}
      <ToggleRow
        label={t('job.confirmDeletes')}
        hint={t('job.confirmDeletesHint')}
        checked={job.confirmDeletes ?? false}
        onChange={(confirmDeletes) => patch({ confirmDeletes })}
      />
      <ToggleRow
        label={t('engine.emptyGuard')}
        hint={t('engine.emptyGuardHint')}
        checked={job.emptyGuard ?? true}
        onChange={(emptyGuard) => patch({ emptyGuard })}
      />
    </PartGroup>
  )
}
