import { NumberField } from '@glimstone/react/NumberField'
import { useEffect, useRef, useState } from 'react'

import { SettingRow } from './SettingRow'
import { ToggleRow } from './ToggleRow'
import { Card } from '../lib/glimstone/Card'
import type { RawJob } from '../lib/api'
import { useT } from '../lib/i18n'
import type { useJobConfig } from '../pages/Editor'
import { wholeNumber } from '../pages/settings/rows'

/** How long a typed brake value waits before it is saved, as on the settings page. */
const SETTLE_MS = 700

type Brake = 'brakePercent' | 'changePercent' | 'brakeFloor'

const BRAKES: {
  setting: Brake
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
 * What keeps a run of this job from doing too much: the switch that lets
 * deletions wait for a tick, and the brakes that hold a run. They work whether
 * or not the anomaly notes are on, and are written through the page's own copy
 * of the configuration, so editing the job afterwards keeps them.
 */
export function BrakesCard({
  job,
  config,
  hueIndex,
}: {
  job: string
  config: ReturnType<typeof useJobConfig>
  hueIndex: number
}) {
  const { t } = useT()
  const saved: RawJob = config.jobs?.find((j) => j.name === job) ?? {}
  // What is typed shows at once; the file gets it once the typing settles,
  // since every save makes the engine reload.
  const [typed, setTyped] = useState<Partial<Record<Brake, number>>>({})
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<(() => void) | null>(null)

  const write = (change: Partial<RawJob>) => void config.amend(job, (raw) => ({ ...raw, ...change }))

  // Leaving the page sends a value still waiting to settle.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
      pending.current?.()
    },
    [],
  )

  const type = (setting: Brake, value: number) => {
    const next = { ...typed, [setting]: value }
    setTyped(next)
    if (timer.current) clearTimeout(timer.current)
    pending.current = () => write(next)
    timer.current = setTimeout(() => {
      timer.current = null
      pending.current = null
      write(next)
      setTyped({})
    }, SETTLE_MS)
  }

  return (
    <div data-new="job-brakes">
      <Card title={t('job.brakes')} hint={t('job.brakesHint')} hueIndex={hueIndex}>
        {BRAKES.map(({ setting, label, hint, max, share }) => {
          const value = typed[setting] ?? saved[setting] ?? config.newJob?.[setting] ?? 0
          // The engine leaves a brake on deletions out while they wait to be confirmed.
          const rests = setting === 'brakePercent' && (saved.confirmDeletes ?? false)
          return (
            <SettingRow
              key={setting}
              label={t(label)}
              hint={t(hint)}
              rests={rests ? t('engine.brakeRests', { option: t('job.confirmDeletes') }) : undefined}
            >
              <span className="flex items-center gap-2">
                {share && value === 0 && !rests && <span className="text-subline text-stone-textMuted">{t('engine.off')}</span>}
                <NumberField
                  value={value}
                  min={0}
                  max={max}
                  aria-label={t(label)}
                  unit={share ? '%' : undefined}
                  className="w-36"
                  disabled={rests}
                  onChange={(e) => {
                    const v = wholeNumber(e.currentTarget.value)
                    if (v !== null) type(setting, v)
                  }}
                />
              </span>
            </SettingRow>
          )
        })}
        <ToggleRow
          label={t('job.confirmDeletes')}
          hint={t('job.confirmDeletesHint')}
          checked={saved.confirmDeletes ?? false}
          onChange={(confirmDeletes) => write({ confirmDeletes })}
        />
        <ToggleRow
          label={t('engine.emptyGuard')}
          hint={t('engine.emptyGuardHint')}
          checked={saved.emptyGuard ?? true}
          onChange={(emptyGuard) => write({ emptyGuard })}
        />
      </Card>
    </div>
  )
}
