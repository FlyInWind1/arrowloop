import { PasswordField } from '@glimstone/react/PasswordField'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../lib/glimstone/Button'
import { ConfirmWindow } from '../../components/ConfirmWindow'
import { FieldRow } from '../../components/Field'
import { IconExport, IconImport } from '../../components/glyphs'
import { replay } from '../../lib/animate'
import { api, ApiError, type RawJob } from '../../lib/api'
import { download, pickFile, type PickedFile } from '../../lib/download'
import { errorText } from '../../lib/errorText'
import { useT, type TranslationKey } from '../../lib/i18n'
import { importSections, type ImportPlan, type ImportSection } from '../../lib/importPlan'
import { limitsAfterImport, limitsAfterRestore } from '../../lib/jobNetwork'
import { localDay } from '../../lib/localDay'
import { signInSettled, withPassword } from '../../lib/signIn'

/** What became of the jobs' network limits, kept over the reload that follows an import. */
const LIMITS_SAID = 'arrowloop.importedLimits'

/** The jobs as they stand on a phone, and none where nothing limits their networks or they cannot be read. */
async function jobsOnPhone(): Promise<RawJob[]> {
  try {
    return (await api.capabilities()).device ? (await api.config()).jobs : []
  } catch {
    return []
  }
}

/**
 * Exports the whole setup, every job and setting, to a file and imports it
 * back, as the last line of the backups card. A file made while a password is
 * set is locked with it, and importing it asks for that password. The same
 * Import takes a FolderSync backup or export or a luckyBackup profile and adds
 * their jobs beside the ones already here.
 */
export function BackupRow({ bare = false }: { bare?: boolean }) {
  const { t } = useT()
  const [restoring, setRestoring] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** What a file from another program left out when it brought nothing to add. */
  const [leftOut, setLeftOut] = useState<ImportSection[]>([])
  /** Our own backup, waiting for the password it is locked with. */
  const [locked, setLocked] = useState<PickedFile | null>(null)
  const [password, setPassword] = useState('')
  /** Why the password in the open window cannot stand. */
  const [refusal, setRefusal] = useState<string | null>(null)
  /** A file and what importing it does, waiting for confirmation. */
  const [preview, setPreview] = useState<{ file: PickedFile; plan: ImportPlan; password: string } | null>(null)
  const exportButton = useRef<HTMLButtonElement>(null)
  // Keys the error, so each refused import remounts it and shakes again.
  const [refused, setRefused] = useState(0)
  const [limitsSaid] = useState(() => sessionStorage.getItem(LIMITS_SAID))
  useEffect(() => sessionStorage.removeItem(LIMITS_SAID), [])

  function fail(message: string, sections: ImportSection[] = []) {
    setError(message)
    setLeftOut(sections)
    setRefused((n) => n + 1)
  }

  // Everything the page holds was read from the configuration that changed.
  const landed = () => window.location.reload()

  function askPassword(file: PickedFile | null, why: string | null = null) {
    setPassword('')
    setRefusal(why)
    setLocked(file)
  }

  /**
   * Makes the change, and on a phone gives the jobs it brought the limits every
   * job had before. A save that fails is told as well, since the change stands.
   */
  async function bring(change: () => Promise<unknown>, limited: typeof limitsAfterImport<RawJob>, done: TranslationKey, carried?: TranslationKey) {
    const before = await jobsOnPhone()
    await change()
    if (before.length === 0) return
    try {
      const jobs = limited(before, (await api.config()).jobs)
      if (!jobs) return
      await api.saveConfig(jobs)
      if (carried) sessionStorage.setItem(LIMITS_SAID, t(carried))
    } catch (e) {
      sessionStorage.setItem(LIMITS_SAID, `${t(done)}\n${errorText(t, e)}`)
    }
  }

  function replace(file: PickedFile, key: string) {
    setRestoring(true)
    setError(null)
    bring(() => api.restoreConfig(file.text, key), limitsAfterRestore, 'settings.imported', 'settings.importedLimits')
      .then(landed)
      .catch((e: Error) => fail(errorText(t, e)))
      .finally(() => setRestoring(false))
  }

  function save() {
    withPassword(() => api.backup())
      .then((doc) => {
        download(`arrowloop-${localDay(new Date())}.json`, doc, 'application/json')
        replay(exportButton.current, 'glim-confirm')
      })
      .catch((e: Error) => {
        if (!signInSettled(e)) fail(errorText(t, e))
      })
  }

  const eye = { show: t('secret.show'), hide: t('secret.hide') }

  function add(file: PickedFile) {
    setRestoring(true)
    setError(null)
    bring(() => api.applyImport(file), limitsAfterImport, 'import.added')
      .then(landed)
      .catch((e: Error) => fail(errorText(t, e)))
      .finally(() => setRestoring(false))
  }

  // The engine tells the files apart by what is in them, not by their names.
  function look(file: PickedFile, key = '') {
    setRestoring(true)
    setError(null)
    setLeftOut([])
    api
      .checkImport(file, key)
      .then((plan) => {
        if (plan.source !== 'ArrowLoop' && plan.jobs.length === 0 && plan.targets.length === 0) fail(t('import.nothing'), importSections(plan, t))
        else setPreview({ file, plan, password: key })
      })
      .catch((e: Error) => {
        const code = e instanceof ApiError ? e.code : undefined
        if (code === 'backup-locked') askPassword(file)
        else if (code === 'backup-password') askPassword(file, t('backup.wrongPassword'))
        else fail(errorText(t, e))
      })
      .finally(() => setRestoring(false))
  }

  // Neutral: the one filled accent on a page belongs to its main action,
  // and neither of these is what Settings exists for.
  const buttons = (
    <div data-new="import-others" data-testid="backup-buttons" className="flex flex-wrap items-center justify-end gap-3">
      <Button label={t('backup.export')} labelKey="backup.export" glyph={<IconExport />} ref={exportButton} onClick={save} />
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
        <FieldRow label={t('backup.title')} hint={t('backup.hint') + ' ' + t('backup.importOthers')}>
          {buttons}
        </FieldRow>
      )}
      {limitsSaid && (
        <p role="status" className="whitespace-pre-line text-subline text-stone-textSub">
          {limitsSaid}
        </p>
      )}
      {error && (
        <div key={refused} className="glim-shake text-subline">
          <p className="text-statusFail">{error}</p>
          <Sections sections={leftOut} />
        </div>
      )}

      {locked && (
        <ConfirmWindow
          title={t('backup.import')}
          message={t('backup.locked')}
          confirmLabel={t('signin.reauth.confirm')}
          cancelLabel={t('confirm.cancel')}
          extra={
            <FieldRow label={t('backup.password')}>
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
          }
          onCancel={() => askPassword(null)}
          onConfirm={() => {
            askPassword(null)
            look(locked, password)
          }}
        />
      )}

      {preview && (
        <ConfirmWindow
          {...(preview.plan.source === 'ArrowLoop'
            ? {
                title: t('backup.import'),
                message: t('backup.confirm', { file: preview.file.name }),
                confirmLabel: t('backup.import'),
                confirmLabelKey: 'backup.import',
                confirmAsk: { verb: 'overwrite' as const },
              }
            : {
                title: t('import.title', { source: preview.plan.source }),
                message: t('import.confirm', { file: preview.file.name }),
                confirmLabel: t('import.add'),
                confirmLabelKey: 'import.add',
              })}
          confirmGlyph={<IconImport />}
          cancelLabel={t('confirm.cancel')}
          size="large"
          extra={
            <div className="grid gap-3">
              {preview.plan.plain && <p className="mt-3 text-subline text-statusWarn">{t('backup.plain')}</p>}
              <Sections sections={importSections(preview.plan, t)} />
            </div>
          }
          onCancel={() => setPreview(null)}
          onConfirm={() => {
            const { file, plan, password } = preview
            setPreview(null)
            if (plan.source === 'ArrowLoop') replace(file, password)
            else add(file)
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
