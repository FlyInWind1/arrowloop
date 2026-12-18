import { backupCount, backupCredentialsRow, backupPasswordRow, componentText, type AutoBackupCardText, type AutoBackupSettings } from '@glimstone/core'
import { Button } from '@glimstone/react/Button'
import { Card } from '@glimstone/react/Card'
import { ConfirmButton } from '@glimstone/react/ConfirmButton'
import { InfoBubble } from '@glimstone/react/InfoBubble'
import { NumberField } from '@glimstone/react/NumberField'
import { PasswordField } from '@glimstone/react/PasswordField'
import { PathField } from '@glimstone/react/PathField'
import { TimePicker } from '@glimstone/react/TimePicker'
import { Toggle } from '@glimstone/react/Toggle'
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'

import { FolderPicker } from '../../components/FolderPicker'
import { api, type AutoBackups, type Settings } from '../../lib/api'
import { errorText } from '../../lib/errorText'
import { useT, type Translate } from '../../lib/i18n'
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
      <ScheduleCard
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
        stored={state?.files.length ?? 0}
        text={text}
        pickFolder={(current) => new Promise((answer) => setPicking({ start: current || state?.folder, answer }))}
        folderPlaceholder={state?.folder}
        folderError={folderError ?? undefined}
        failures={failures}
        hueIndex={hueIndex}
      />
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

/** The bar holds a slot per kept copy up to this many, and scales beyond, so it stays on one line. */
const MAX_SLOTS = 30

const inset: CSSProperties = {
  background: 'var(--stone-surface2)',
  borderRadius: 'var(--radius-nested)',
  padding: 'var(--space-8)',
}

const sub: CSSProperties = {
  margin: 0,
  fontSize: 'var(--text-subline)',
  color: 'var(--stone-text-sub)',
}

function ago(made: Date, locale: string, now: Date): string {
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const minutes = Math.max(1, Math.round((now.getTime() - made.getTime()) / 60000))
  if (minutes < 60) return rtf.format(-minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (hours < 24) return rtf.format(-hours, 'hour')
  const days = Math.round(hours / 24)
  if (days < 30) return rtf.format(-days, 'day')
  return rtf.format(-Math.round(days / 30), 'month')
}

/** The next run: everyDays after the newest copy at the set time, or the next time the clock passes it. */
function nextRun(latest: Date | null, everyDays: number, at: string, now: Date): Date {
  const [h, m] = at.split(':').map(Number)
  const next = new Date(latest ?? now)
  if (latest) next.setDate(next.getDate() + everyDays)
  next.setHours(h, m, 0, 0)
  while (next <= now) next.setDate(next.getDate() + 1)
  return next
}

/** The next backup in words: today and tomorrow by name, a later day by its date. */
function nextLine(next: Date, at: string, t: Translate, locale: string, now: Date): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((day(next) - day(now)) / 86400000)
  if (days === 0) return t('autoBackup.nextToday', { time: at })
  if (days === 1) return t('autoBackup.nextTomorrow', { time: at })
  return t('autoBackup.nextOn', { day: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(next), time: at })
}

function Slots({ stored, keep, on }: { stored: number; keep: number; on: boolean }) {
  const slots = Math.min(keep, MAX_SLOTS)
  const filled = keep > MAX_SLOTS ? Math.round((stored / keep) * slots) : stored
  const pill: CSSProperties = { width: 10, height: 22, borderRadius: 3 }
  return (
    <span aria-hidden className="flex" style={{ gap: 5 }}>
      {Array.from({ length: slots }, (_, i) => {
        const look: CSSProperties =
          i < filled
            ? { background: 'var(--accent)' }
            : i === filled && on
              ? { outline: '2px dashed var(--accent)', outlineOffset: -2 }
              : {
                  background: 'color-mix(in oklab, var(--stone-text) 14%, transparent)',
                }
        return <span key={i} style={{ ...pill, ...look }} />
      })}
    </span>
  )
}

function ScheduleRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div
      style={{ ...inset, padding: 'var(--space-4) var(--space-6)' }}
      className="flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-3"
      data-glim-label={label}
      data-new="schedule-row"
    >
      <span className="flex items-center gap-1.5 text-body" style={{ color: 'var(--stone-text)' }}>
        {label}
        {hint && <InfoBubble tip={hint} />}
      </span>
      {children}
    </div>
  )
}

function Lock() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden style={{ color: 'var(--accent)', flexShrink: 0 }}>
      <path d="M7 10V7a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <rect x="4" y="10" width="16" height="12" rx="2.5" fill="currentColor" />
    </svg>
  )
}

/**
 * The card itself: a head that says whether backups run, when the last one
 * was made and when the next one is due, with a bar of the kept copies, then
 * the schedule and the folder, and the password that protects the copies.
 */
function ScheduleCard({
  value,
  onChange,
  locked,
  onPassword,
  credentials,
  onCredentials,
  latest,
  stored,
  text,
  pickFolder,
  folderPlaceholder,
  folderError,
  failures,
  hueIndex,
}: {
  value: AutoBackupSettings
  onChange: (next: AutoBackupSettings) => void
  locked: boolean
  onPassword: (password: string) => Promise<unknown>
  credentials: boolean
  onCredentials: (on: boolean) => void
  latest: Date | null
  stored: number
  text: AutoBackupCardText
  pickFolder: (current: string) => Promise<string | null>
  folderPlaceholder?: string
  folderError?: string
  failures: string[]
  hueIndex: number
}) {
  const { t, locale } = useT()
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<string>()
  // A count stays as typed while it is no count yet, so the field can be emptied and typed again.
  const [days, setDays] = useState<string | null>(null)
  const [keep, setKeep] = useState<string | null>(null)
  const set = (part: Partial<AutoBackupSettings>) => onChange({ ...value, ...part })
  const row = backupPasswordRow(locked, typed, busy)
  const carry = backupCredentialsRow(credentials, { locked, passwordCall: true, sealed: false }, text)

  function lock(password: string) {
    setBusy(true)
    setRefused(undefined)
    onPassword(password)
      .then(
        () => setTyped(''),
        (e: unknown) => setRefused(e instanceof Error ? e.message : String(e)),
      )
      .finally(() => setBusy(false))
  }

  const now = new Date()
  const at = value.at ?? '03:00'
  const last = latest ? t('autoBackup.lastMade', { when: ago(latest, locale, now) }) : t('autoBackup.noneYet')
  const status = value.on ? `${last} · ${nextLine(nextRun(latest, value.everyDays, at, now), at, t, locale, now)}` : last
  const kept = Math.min(stored, value.keep)
  const protection = locked
    ? { title: t('autoBackup.sealedTitle'), line: t(carry.checked ? 'autoBackup.signInsCarried' : 'autoBackup.signInsLeftOut') }
    : { title: t('autoBackup.openTitle'), line: t('autoBackup.openLine') }

  return (
    <Card title={text.title} hint={text.hint} hueIndex={hueIndex}>
      <div className="flex flex-col" style={{ gap: 'var(--space-8)' }}>
        <div style={inset} className="flex flex-wrap items-center gap-x-6 gap-y-4">
          <Toggle checked={value.on} onChange={(on) => set({ on })} label={text.on} hideLabel />
          <div className="min-w-0 flex-1">
            <p
              style={{
                margin: 0,
                fontSize: '1.25rem',
                fontWeight: 600,
                color: 'var(--stone-text)',
              }}
            >
              {value.on ? t('autoBackup.stateOn') : t('autoBackup.stateOff')}
            </p>
            <p style={{ ...sub, marginTop: 'var(--space-3)' }}>{status}</p>
          </div>
          <div className="flex flex-col items-end" style={{ gap: 'var(--space-4)' }}>
            <Slots stored={kept} keep={value.keep} on={value.on} />
            <span style={sub}>{t('autoBackup.kept', { count: kept, keep: value.keep })}</span>
          </div>
        </div>

        {failures.length > 0 && (
          <div className="flex flex-col" style={{ gap: 'var(--space-3)' }}>
            {failures.map((line) => (
              <p key={line} className="glim-backup-said" role="alert">
                {line}
              </p>
            ))}
          </div>
        )}

        {value.on && (
          <>
            <div className="flex flex-col" style={{ gap: 'var(--space-3)' }}>
              <ScheduleRow label={t('autoBackup.everyDaysShort')} hint={text.everyDaysHint}>
                <NumberField
                  aria-label={text.everyDays}
                  min={1}
                  max={365}
                  value={days ?? String(value.everyDays)}
                  onChange={(e) => {
                    const n = backupCount(e.currentTarget.value, 365)
                    setDays(n === null ? e.currentTarget.value : null)
                    if (n !== null) set({ everyDays: n })
                  }}
                  onBlur={() => setDays(null)}
                />
              </ScheduleRow>
              <ScheduleRow label={t('autoBackup.atShort')} hint={text.atHint}>
                <TimePicker label={text.at} value={at} onChange={(at) => at && set({ at })} text={text.timePicker} />
              </ScheduleRow>
              <ScheduleRow label={t('autoBackup.keepShort')} hint={text.keepHint}>
                <NumberField
                  aria-label={text.keep}
                  min={1}
                  max={1000}
                  value={keep ?? String(value.keep)}
                  onChange={(e) => {
                    const n = backupCount(e.currentTarget.value, 1000)
                    setKeep(n === null ? e.currentTarget.value : null)
                    if (n !== null) set({ keep: n })
                  }}
                  onBlur={() => setKeep(null)}
                />
              </ScheduleRow>
            </div>

            <div className="flex items-center gap-x-6" data-glim-label={t('autoBackup.folderShort')}>
              <span className="flex items-center gap-1.5 text-body" style={{ minWidth: '7rem', color: 'var(--stone-text)' }}>
                {t('autoBackup.folderShort')}
                <InfoBubble tip={text.folderHint} />
              </span>
              <PathField
                className="min-w-0 flex-1"
                width="fill"
                label={text.folder}
                value={value.folder}
                onChange={(folder) => set({ folder })}
                pick={pickFolder}
                placeholder={folderPlaceholder}
                text={{ pick: text.pick }}
                error={folderError}
              />
            </div>
          </>
        )}

        <div
          data-new="auto-backup-password"
          className="flex flex-wrap items-center gap-x-6 gap-y-4"
          style={{
            ...inset,
            background: 'color-mix(in oklab, var(--accent) 12%, var(--stone-surface2))',
          }}
        >
          <Lock />
          <div className="min-w-0 flex-[1_1_14rem]">
            <p style={{ margin: 0, fontWeight: 600, color: 'var(--stone-text)' }}>{protection.title}</p>
            <p style={{ ...sub, marginTop: 'var(--space-2)' }}>{protection.line}</p>
          </div>
          <span className="flex items-center gap-x-3">
            <span style={{ ...sub, color: 'var(--stone-text)' }}>{t('autoBackup.signIns')}</span>
            <Toggle checked={carry.checked} refused={carry.refused} onChange={onCredentials} label={text.credentials} hideLabel />
          </span>
          {locked ? (
            <ConfirmButton
              label={t('autoBackup.passwordRemove')}
              labelKey="autoBackup.passwordRemove"
              verb="remove"
              text={text.confirmButton}
              disabled={!row.canRemove}
              onConfirm={() => lock('')}
            />
          ) : (
            <span className="glim-backup-password" style={{ flex: '0 1 auto' }}>
              <PasswordField
                value={typed}
                onChange={(e) => setTyped(e.currentTarget.value)}
                autoComplete="new-password"
                aria-label={text.password}
                text={text.passwordField}
                error={refused}
              />
              <Button label={t('autoBackup.passwordSet')} labelKey="autoBackup.passwordSave" busy={busy} disabled={!row.canSave} onClick={() => lock(typed)} />
            </span>
          )}
        </div>

        <div>
          <BackupRow locked={locked} bare />
        </div>
      </div>
    </Card>
  )
}
