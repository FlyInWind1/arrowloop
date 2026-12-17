import { componentText, type AutoBackupCardText, type AutoBackupSettings } from '@glimstone/core'
import { AutoBackupCard as GlimAutoBackupCard } from '@glimstone/react/AutoBackupCard'
import { useEffect, useMemo, useState } from 'react'

import { FolderPicker } from '../../components/FolderPicker'
import { api, type AutoBackups, type Settings } from '../../lib/api'
import { errorText } from '../../lib/errorText'
import { useT } from '../../lib/i18n'
import { BackupRow } from './BackupRow'
import { Reading, useEngineSettings } from './engineSettings'

type Stored = NonNullable<Settings['autoBackup']>

function schedule(auto: Stored): AutoBackupSettings {
  return { on: !auto.off, everyDays: auto.everyDays ?? 1, at: auto.at ?? '03:00', keep: auto.keep ?? 7, folder: auto.folder ?? '' }
}

/** The stored setting with the parts the card changed, so a default the engine keeps is not written down. */
function changed(auto: Stored, next: AutoBackupSettings): Stored {
  const was = schedule(auto)
  const out = { ...auto }
  if (next.on !== was.on) out.off = !next.on
  if (next.everyDays !== was.everyDays) out.everyDays = next.everyDays
  if (next.at !== was.at) out.at = next.at
  if (next.keep !== was.keep) out.keep = next.keep
  if (next.folder !== was.folder) out.folder = next.folder
  return out
}

/** The copies of the setup the engine keeps on its own, and the one made by hand. */
export function AutoBackupCard({ hueIndex }: { hueIndex: number }) {
  const { t, lang } = useT()
  const { loaded, draft, patch, error } = useEngineSettings()
  const [state, setState] = useState<AutoBackups | null>(null)
  // The engine turns down a folder it cannot write to, and says why under the field.
  const [folderError, setFolderError] = useState<string | null>(null)
  // The card waits on the folder picker's answer while it is open.
  const [picking, setPicking] = useState<{ start?: string; answer: (folder: string | null) => void } | null>(null)

  // Read again after every save, since a new folder or a smaller count
  // changes what is there.
  useEffect(() => {
    api.autoBackups().then(setState, () => setState(null))
  }, [loaded])

  // ArrowLoop's own words, which say what its copies hold and which the
  // phone and the settings search share.
  const text = useMemo((): AutoBackupCardText => {
    const words = componentText(lang)
    return {
      title: t('autoBackup.title'),
      hint: t('autoBackup.hint'),
      on: t('autoBackup.on'),
      everyDays: t('autoBackup.everyDays'),
      everyDaysHint: t('autoBackup.everyDaysHint'),
      at: t('autoBackup.at'),
      atHint: t('autoBackup.atHint'),
      keep: t('autoBackup.keep'),
      keepHint: t('autoBackup.keepHint'),
      folder: t('autoBackup.folder'),
      folderHint: t('autoBackup.folderHint'),
      pick: t('pick.title'),
      latest: t('autoBackup.latest'),
      none: t('autoBackup.none'),
      password: t('autoBackup.password'),
      passwordHint: t('autoBackup.passwordHint'),
      passwordKept: t('autoBackup.passwordKept'),
      passwordSave: t('autoBackup.passwordSave'),
      passwordReplace: t('autoBackup.passwordReplace'),
      passwordRemove: t('autoBackup.passwordRemove'),
      passwordField: { ...words.passwordField, show: t('secret.show'), hide: t('secret.hide') },
      timePicker: words.timePicker,
      sealed: words.autoBackupCard.sealed,
      sealedHint: words.autoBackupCard.sealedHint,
      unlocked: words.autoBackupCard.unlocked,
      unlockedHint: words.autoBackupCard.unlockedHint,
      groupPlan: words.autoBackupCard.groupPlan,
      groupPlace: words.autoBackupCard.groupPlace,
      groupProtect: words.autoBackupCard.groupProtect,
      passwordNew: words.autoBackupCard.passwordNew,
      credentials: words.autoBackupCard.credentials,
      credentialsHint: words.autoBackupCard.credentialsHint,
      credentialsWaiting: words.autoBackupCard.credentialsWaiting,
      credentialsUnlocked: words.autoBackupCard.credentialsUnlocked,
      confirmButton: words.confirmButton,
    }
  }, [t, lang])

  if (!loaded) return <Reading title={t('autoBackup.title')} error={error} hueIndex={hueIndex} />

  const auto = draft.autoBackup ?? {}
  const latest = state?.files[0]
  const failures = [
    state?.last?.error && t('autoBackup.failed', { error: state.last.error }),
    state?.last?.targetsLeftOut && t('autoBackup.noTargets', { error: state.last.targetsLeftOut }),
  ].filter((line): line is string => !!line)

  return (
    <div data-new="auto-backup">
      {/* The password row is drawn inside GlimStone's card, so its dot stands on the card. */}
      <div data-new="auto-backup-password">
        <GlimAutoBackupCard
          value={schedule(auto)}
          onChange={(next) => {
            // While the folder differs from the saved one, a refusal is about the folder.
            const folderUnsaved = next.folder !== (loaded.autoBackup?.folder ?? '')
            if (!folderUnsaved) setFolderError(null)
            patch({ autoBackup: changed(auto, next) }, folderUnsaved ? setFolderError : undefined)
          }}
          locked={!!state?.locked}
          credentials={auto.credentials ?? true}
          onCredentials={(on) => patch({ autoBackup: { ...auto, credentials: on } })}
          onPassword={(password) =>
            api.setBackupPassword(password).then(setState, (e: Error) => {
              throw new Error(errorText(t, e))
            })
          }
          latest={latest ? new Date(latest.made) : null}
          text={text}
          app="ArrowLoop"
          lang={lang}
          pickFolder={(current) => new Promise((answer) => setPicking({ start: current || state?.folder, answer }))}
          folderPlaceholder={state?.folder}
          folderError={folderError ?? undefined}
          failures={failures}
          hueIndex={hueIndex}
          labelKeys={{ save: 'autoBackup.passwordSave', replace: 'autoBackup.passwordReplace', remove: 'autoBackup.passwordRemove' }}
          moreTitle={t('settings.backupFile')}
        >
          <BackupRow locked={!!state?.locked} />
        </GlimAutoBackupCard>
      </div>
      <FolderPicker
        open={picking !== null}
        start={picking?.start}
        onClose={() => {
          picking?.answer(null)
          setPicking(null)
        }}
        onPick={(folder) => {
          picking?.answer(folder)
          setPicking(null)
        }}
      />
    </div>
  )
}
