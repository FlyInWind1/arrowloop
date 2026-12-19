import { useRef, useState } from 'react'

import { Button } from '../../lib/glimstone/Button'
import { PasswordField } from '../../lib/glimstone/PasswordField'
import { ConfirmWindow } from '../../components/ConfirmWindow'
import { FieldRow } from '../../components/Field'
import { IconExport, IconImport } from '../../components/glyphs'
import { replay } from '../../lib/animate'
import { api, ApiError } from '../../lib/api'
import { backupLocked } from '../../lib/backupKey'
import { download, pickFile, type PickedFile } from '../../lib/download'
import { errorText } from '../../lib/errorText'
import { useT } from '../../lib/i18n'
import { importSections, type ImportPlan, type ImportSection } from '../../lib/importPlan'
import { wantsSignIn, withPassword } from '../../lib/signIn'
import { SettingsRow } from './rows'

/**
 * Exports the whole setup, every job and setting, to a file and imports it
 * back, as the last line of the backups card. The file carries the install's
 * key and the targets only locked with a password, which is the backup
 * password without asking when locked says one is set. The same Import takes
 * a FolderSync backup or export or a luckyBackup profile and adds their jobs
 * beside the ones already here.
 */
export function BackupRow({ locked = false, bare = false }: { locked?: boolean; bare?: boolean }) {
  const { t } = useT()
  const [restoring, setRestoring] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** What a file from another program left out when it brought nothing to add. */
  const [leftOut, setLeftOut] = useState<ImportSection[]>([])
  /** Our own backup, waiting for confirmation and, when its key is locked, the password. */
  const [picked, setPicked] = useState<{ file: PickedFile; locked: boolean } | null>(null)
  /** The export window, which asks for the password that brings the secrets along. */
  const [exporting, setExporting] = useState(false)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  /** Why the password in the open window cannot stand. */
  const [refusal, setRefusal] = useState<string | null>(null)
  /** Another program's file and what it adds, waiting for confirmation. */
  const [preview, setPreview] = useState<{ file: PickedFile; plan: ImportPlan } | null>(null)
  const exportButton = useRef<HTMLButtonElement>(null)
  // Keys the error, so each refused import remounts it and shakes again.
  const [refused, setRefused] = useState(0)

  function fail(message: string, sections: ImportSection[] = []) {
    setError(message)
    setLeftOut(sections)
    setRefused((n) => n + 1)
  }

  // Everything the page holds was read from the configuration that changed.
  const landed = () => window.location.reload()

  function ask(next: { file: PickedFile; locked: boolean } | null, why: string | null = null) {
    setPassword('')
    setAgain('')
    setRefusal(why)
    setPicked(next)
  }

  function replace(file: PickedFile, key: string) {
    setRestoring(true)
    setError(null)
    api
      .restoreConfig(file.text, key)
      .then(landed)
      .catch((e: Error) => {
        // Nothing was replaced, so the window comes back for another try.
        if (e instanceof ApiError && e.code === 'backup-password') ask({ file, locked: true }, t('backup.wrongPassword'))
        else if (e instanceof ApiError && e.code === 'backup-locked') ask({ file, locked: true })
        else fail(errorText(t, e))
      })
      .finally(() => setRestoring(false))
  }

  function exportFile() {
    if (password !== again) {
      setRefusal(t('backup.passwordMismatch'))
      return
    }
    setExporting(false)
    ask(null)
    save(password)
  }

  function save(key: string) {
    withPassword(() => api.backup(key))
      .then((doc) => {
        const day = new Date().toISOString().slice(0, 10)
        download(`arrowloop-${day}.json`, doc, 'application/json')
        replay(exportButton.current, 'glim-confirm')
      })
      // The password question was closed, or the page went to the sign-in.
      .catch((e: Error) => {
        if (!wantsSignIn(e)) fail(errorText(t, e))
      })
  }

  const eye = { show: t('secret.show'), hide: t('secret.hide') }

  function add(file: PickedFile) {
    setRestoring(true)
    setError(null)
    api
      .applyImport(file)
      .then(landed)
      .catch((e: Error) => fail(errorText(t, e)))
      .finally(() => setRestoring(false))
  }

  // The engine tells the files apart by what is in them, not by their names.
  function look(file: PickedFile) {
    setRestoring(true)
    setError(null)
    setLeftOut([])
    api
      .checkImport(file)
      .then((plan) => {
        if (plan.source === 'ArrowLoop') ask({ file, locked: backupLocked(file.text) })
        else if (plan.jobs.length === 0 && plan.targets.length === 0) fail(t('import.nothing'), importSections(plan, t))
        else setPreview({ file, plan })
      })
      .catch((e: Error) => fail(errorText(t, e)))
      .finally(() => setRestoring(false))
  }

  // Neutral: the one filled accent on a page belongs to its main action,
  // and neither of these is what Settings exists for.
  const buttons = (
    <div data-new="import-others" data-testid="backup-buttons" className="flex flex-wrap items-center justify-end gap-3">
      <span data-new="backup-password">
        <Button
          label={t('backup.export')}
          labelKey="backup.export"
          glyph={<IconExport />}
          ref={exportButton}
          onClick={() => {
            if (locked) {
              save('')
              return
            }
            ask(null)
            setExporting(true)
          }}
        />
      </span>
      <Button
        label={t('backup.import')}
        labelKey="backup.import"
        glyph={<IconImport />}
        busy={restoring}
        disabled={restoring}
        onClick={() => {
          void pickFile('.json,.profile,.zip,.db,application/json,application/zip,text/plain').then((file) => {
            if (file) look(file)
          })
        }}
      />
    </div>
  )

  return (
    <>
      {bare ? (
        buttons
      ) : (
        <SettingsRow label={t('backup.title')} hint={t('backup.hint') + ' ' + t('backup.importOthers')}>
          {buttons}
        </SettingsRow>
      )}
      {error && (
        <div key={refused} className="glim-shake text-subline">
          <p className="text-statusFail">{error}</p>
          <Sections sections={leftOut} />
        </div>
      )}

      {exporting && (
        <ConfirmWindow
          title={t('backup.export')}
          message={t('backup.exportAsk')}
          confirmLabel={t('backup.export')}
          confirmLabelKey="backup.export"
          confirmGlyph={<IconExport />}
          cancelLabel={t('confirm.cancel')}
          extra={
            <div className="flex flex-col gap-3">
              <FieldRow label={t('backup.password')} width="w-full">
                <PasswordField value={password} autoComplete="new-password" text={eye} onChange={(e) => setPassword(e.target.value)} />
              </FieldRow>
              <FieldRow label={t('backup.passwordRepeat')} width="w-full">
                <PasswordField
                  value={again}
                  autoComplete="new-password"
                  text={eye}
                  error={refusal ?? undefined}
                  onChange={(e) => {
                    setAgain(e.target.value)
                    setRefusal(null)
                  }}
                />
              </FieldRow>
              <p className="text-subline text-stone-textMuted">{t('backup.secrets')}</p>
            </div>
          }
          onCancel={() => setExporting(false)}
          onConfirm={exportFile}
        />
      )}

      {picked && (
        <ConfirmWindow
          title={t('backup.import')}
          message={t('backup.confirm', { file: picked.file.name })}
          confirmLabel={t('backup.import')}
          confirmLabelKey="backup.import"
          confirmAsk={{ verb: 'overwrite' }}
          confirmGlyph={<IconImport />}
          cancelLabel={t('confirm.cancel')}
          extra={
            picked.locked ? (
              <FieldRow label={t('backup.password')} hint={t('backup.locked')} width="w-full">
                <PasswordField
                  value={password}
                  text={eye}
                  error={refusal ?? undefined}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    setRefusal(null)
                  }}
                />
              </FieldRow>
            ) : undefined
          }
          onCancel={() => ask(null)}
          onConfirm={() => {
            const { file } = picked
            const key = password
            ask(null)
            replace(file, key)
          }}
        />
      )}

      {preview && (
        <ConfirmWindow
          title={t('import.title', { source: preview.plan.source })}
          message={t('import.confirm', { file: preview.file.name })}
          confirmLabel={t('import.add')}
          confirmLabelKey="import.add"
          confirmGlyph={<IconImport />}
          cancelLabel={t('confirm.cancel')}
          extra={<Sections sections={importSections(preview.plan, t)} />}
          onCancel={() => setPreview(null)}
          onConfirm={() => {
            const { file } = preview
            setPreview(null)
            add(file)
          }}
        />
      )}
    </>
  )
}

function Sections({ sections }: { sections: ImportSection[] }) {
  return sections.map((s) => (
    <section key={s.heading} className="mt-3 text-subline">
      <h3 className="font-semibold">{s.heading}</h3>
      <ul className="list-disc ps-5 break-words">
        {s.lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
    </section>
  ))
}
