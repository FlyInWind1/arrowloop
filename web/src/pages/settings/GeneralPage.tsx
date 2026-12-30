import { componentText } from '@glimstone/core'
import { RateField } from '@glimstone/react/RateField'

import { FieldRow, NumberField, Text } from '../../components/Field'
import { Stack } from '../../components/Shell'
import { ToggleRow } from '../../components/ToggleRow'
import type { WindowSettings } from '../../lib/api'
import { Card } from '../../lib/glimstone/Card'
import { useT } from '../../lib/i18n'
import { formatRate, parseRate } from '../../lib/rate'
import { useSpeedUnit } from '../../lib/speedUnit'
import { AutoBackupCard } from './AutoBackupCard'
import { Reading, useEngineSettings } from './engineSettings'
import { HistoryCard } from './HistoryCard'
import { SystemLogCard } from './SystemLogCard'

/**
 * What concerns the app as a whole: this computer's window, start and key
 * where there is a desktop app, the settings backups, how hard the engine may
 * work on this machine, how long its history keeps a run and what went wrong
 * outside the runs.
 */
export function GeneralPage({
  window: windowSettings,
  onWindow,
}: {
  /** Null on a build with no window of its own. */
  window: WindowSettings | null
  onWindow: (next: WindowSettings) => void
}) {
  const { t } = useT()
  return (
    <Stack>
      {/* Left out rather than shown inert on a build with no window. */}
      {windowSettings && (
        <Card title={t('settings.thisComputer')} hueIndex={0}>
          <ToggleRow
            label={t('window.tray')}
            hint={t('window.trayHint')}
            checked={windowSettings.tray}
            onChange={(tray) => onWindow({ ...windowSettings, tray })}
          />
          {/* Both rely on the tray icon to bring a hidden window back. */}
          <ToggleRow
            label={t('window.close')}
            hint={t('window.closeHint')}
            checked={windowSettings.closeToTray}
            onChange={(closeToTray) => onWindow({ ...windowSettings, closeToTray })}
          />
          <ToggleRow
            label={t('window.minimise')}
            hint={t('window.minimiseHint')}
            checked={windowSettings.minimiseToTray}
            onChange={(minimiseToTray) => onWindow({ ...windowSettings, minimiseToTray })}
          />
          {/* Gated on the platform having an autostart mechanism, or the switch
              would report false however it is pressed. */}
          {windowSettings.canStartWithSystem && (
            <ToggleRow
              label={t('start.withSystem')}
              hint={t('start.withSystemHint')}
              checked={windowSettings.startWithSystem}
              onChange={(startWithSystem) => onWindow({ ...windowSettings, startWithSystem })}
            />
          )}
          {windowSettings.canHoldOnPower && (
            <>
              <ToggleRow
                label={t('window.notOnBattery')}
                hint={t('window.notOnBatteryHint')}
                checked={windowSettings.notOnBattery}
                onChange={(notOnBattery) => onWindow({ ...windowSettings, notOnBattery })}
              />
              <ToggleRow
                label={t('window.notOnMetered')}
                hint={t('window.notOnMeteredHint')}
                checked={windowSettings.notOnMetered}
                onChange={(notOnMetered) => onWindow({ ...windowSettings, notOnMetered })}
              />
            </>
          )}
          {windowSettings.canShadowAlways && (
            <ToggleRow
              label={t('window.shadowAlways')}
              hint={t('window.shadowAlwaysHint')}
              checked={windowSettings.shadowAlways}
              onChange={(shadowAlways) => onWindow({ ...windowSettings, shadowAlways })}
            />
          )}
        </Card>
      )}

      <AutoBackupCard hueIndex={windowSettings ? 1 : 0} />
      <WorkloadCard hueIndex={windowSettings ? 2 : 1} />
      <HistoryCard hueIndex={windowSettings ? 3 : 2} />
      <SystemLogCard hueIndex={windowSettings ? 4 : 3} />
    </Stack>
  )
}

/** How hard the engine may work and where it writes its log of runs. */
function WorkloadCard({ hueIndex }: { hueIndex: number }) {
  const { t, lang } = useT()
  const speed = useSpeedUnit()
  const { loaded, draft, patch, error } = useEngineSettings()
  if (!loaded) return <Reading title={t('settings.workload')} error={error} hueIndex={hueIndex} />
  const rate = parseRate(typeof draft.bwlimit === 'string' ? draft.bwlimit : '')

  return (
    <Card title={t('settings.workload')} hueIndex={hueIndex}>
      <FieldRow label={t('engine.bwlimit')}>
        <RateField
          value={'kb' in rate ? rate.kb : 0}
          onChange={(kb) => patch({ bwlimit: formatRate(kb) })}
          speed={speed}
          timetable={'timetable' in rate ? rate.timetable : undefined}
          onPlain={() => patch({ bwlimit: '' })}
          text={componentText(lang).rateField}
          aria-label={t('engine.bwlimit')}
        />
      </FieldRow>
      <FieldRow label={t('engine.parallel')} short>
        <NumberField
          value={typeof draft.parallelJobs === 'number' ? draft.parallelJobs : 1}
          min={1}
          max={16}
          label={t('engine.parallel')}
          onChange={(v) => patch({ parallelJobs: v })}
        />
      </FieldRow>
      <FieldRow label={t('engine.history')} hint={t('engine.historyHint')}>
        <Text
          value={typeof draft.history === 'string' ? draft.history : ''}
          onChange={(v) => patch({ history: v })}
          placeholder="arrowloop-history.db"
          label={t('engine.history')}
          mono
        />
      </FieldRow>
    </Card>
  )
}
