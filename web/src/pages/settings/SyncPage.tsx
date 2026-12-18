import { SharedListEditor, type Sets } from '../../components/SharedLists'
import { Stack } from '../../components/Shell'
import { ToggleRow } from '../../components/ToggleRow'
import { UnitField } from '../../components/UnitField'
import type { Settings } from '../../lib/api'
import { Card } from '../../lib/glimstone/Card'
import { useT } from '../../lib/i18n'
import { Reading, useEngineSettings, waitMinutes } from './engineSettings'
import { counter, SettingsRow } from './rows'

/**
 * What holds for every job alike: whether the schedules run at all, how often
 * a failed run is tried again, and the lists of patterns jobs take or leave
 * out. Everything else a job carries itself.
 */
export function SyncPage() {
  const { t } = useT()
  const { loaded, draft, patch, error } = useEngineSettings()
  if (!loaded) return <Reading title={t('automatic.title')} error={error} />

  const retry = draft.retry ?? {}
  const setRetry = (next: Partial<NonNullable<Settings['retry']>>) => patch({ retry: { ...retry, ...next } })
  const cardHue = counter()

  return (
    <Stack>
      <Card title={t('automatic.title')} hueIndex={cardHue()}>
        <ToggleRow
          label={t('automatic.pause')}
          checked={!!draft.pauseAutomatic}
          onChange={(v) => patch({ pauseAutomatic: v || undefined })}
          hint={t('automatic.pauseHint')}
        />
      </Card>

      {/* Engine-wide rather than per job: patience after a failure depends on
          the machine, not on a folder pair. */}
      <Card title={t('workload.retries')} hint={t('retry.hint')} hueIndex={cardHue()}>
        <SettingsRow label={t('retry.attempts')} hint={t('retry.attemptsHint')}>
          <UnitField
            value={retry.attempts ?? 3}
            min={0}
            max={10}
            label={t('retry.attempts')}
            onChange={(v) => setRetry({ attempts: v })}
          />
        </SettingsRow>
        {/* Minutes, so nobody has to know the Go duration syntax. */}
        <SettingsRow label={t('retry.wait')} hint={t('retry.waitHint')}>
          <UnitField
            value={waitMinutes(retry.wait)}
            min={1}
            max={1440}
            label={t('retry.wait')}
            unit={t('schedule.unit.minute')}
            onChange={(v) => setRetry({ wait: `${v}m` })}
          />
        </SettingsRow>
      </Card>

      <Card title={t('engine.sets')} hint={t('engine.setsHint')} hueIndex={cardHue()}>
        <SharedListEditor
          sets={(draft.excludeSets as Sets | undefined) ?? {}}
          files={draft.listFiles}
          folder={draft.listsFolder}
          onChange={(next) => patch({ excludeSets: next })}
          editFiles
        />
      </Card>
    </Stack>
  )
}
