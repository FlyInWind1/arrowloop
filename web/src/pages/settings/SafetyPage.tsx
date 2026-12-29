import { NumberField } from '@glimstone/react/NumberField'

import { FieldRow } from '../../components/Field'
import { Stack } from '../../components/Shell'
import { ToggleRow } from '../../components/ToggleRow'
import type { Settings } from '../../lib/api'
import { Card } from '../../lib/glimstone/Card'
import { useT } from '../../lib/i18n'
import { Reading, useEngineSettings } from './engineSettings'
import { counter, wholeNumber } from './rows'

/**
 * The anomaly notes, which tell about a job that keeps failing, runs late or
 * does something far outside its usual range. Each job carries its own brakes,
 * on its page.
 */
export function SafetyPage() {
  const { t } = useT()
  const { loaded, draft, patch, error } = useEngineSettings()
  if (!loaded) return <Reading title={t('nav.anomalies')} error={error} />

  const anomalies = draft.anomalies ?? {}
  const setAnomalies = (next: Partial<NonNullable<Settings['anomalies']>>) => patch({ anomalies: { ...anomalies, ...next } })
  const on = !anomalies.off
  const cardHue = counter()

  return (
    <Stack>
      <div data-new="anomalies-module">
        <Card title={t('nav.anomalies')} hueIndex={cardHue()}>
          <ToggleRow
            label={t('nav.anomalies')}
            hint={t('anomaly.moduleHint')}
            checked={on}
            onChange={(next) => setAnomalies({ off: !next })}
          />
          {/* The notes only mean something while the switch is on, so they
              are absent rather than dimmed when it is off. A held job is
              still told, since the brakes hold whatever the switch says. */}
          {on && (
            <>
              <FieldRow label={t('anomaly.failingAfter')} hint={t('anomaly.failingAfterHint')}>
                <NumberField
                  value={anomalies.failingAfter ?? 3}
                  min={0}
                  max={50}
                  aria-label={t('anomaly.failingAfter')}
                  className="w-36"
                  onChange={(e) => {
                    const v = wholeNumber(e.currentTarget.value)
                    if (v !== null) setAnomalies({ failingAfter: v })
                  }}
                />
              </FieldRow>
              <FieldRow label={t('anomaly.overdueDays')} hint={t('anomaly.overdueDaysHint')}>
                <NumberField
                  value={anomalies.overdueDays ?? 2}
                  min={0}
                  max={365}
                  aria-label={t('anomaly.overdueDays')}
                  unit={t('anomaly.overdueUnit')}
                  onChange={(e) => {
                    const v = wholeNumber(e.currentTarget.value)
                    if (v !== null) setAnomalies({ overdueDays: v })
                  }}
                />
              </FieldRow>
              <ToggleRow
                label={t('anomaly.unusual')}
                hint={t('anomaly.unusualHint')}
                checked={anomalies.unusual ?? true}
                onChange={(v) => setAnomalies({ unusual: v })}
              />
            </>
          )}
          <ToggleRow
            label={t('anomaly.notifyHeld')}
            checked={anomalies.notifyHeld ?? true}
            onChange={(v) => setAnomalies({ notifyHeld: v })}
            hint={t('anomaly.notifyHeldHint')}
          />
          {on && (
            <ToggleRow
              label={t('anomaly.notifyNotes')}
              checked={!!anomalies.notifyNotes}
              onChange={(v) => setAnomalies({ notifyNotes: v })}
              hint={t('anomaly.notifyNotesHint')}
            />
          )}
          <div data-new="monthly-check">
            <ToggleRow
              label={t('settings.autoCheck')}
              hint={t('settings.autoCheckHint')}
              checked={!draft.autoCheck?.off}
              onChange={(next) => patch({ autoCheck: { off: !next } })}
            />
          </div>
        </Card>
      </div>
    </Stack>
  )
}
