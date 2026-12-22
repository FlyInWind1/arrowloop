import { componentText, copyText, signInShortHint } from '@glimstone/core'
import { Button } from '@glimstone/react/Button'
import { Card } from '@glimstone/react/Card'
import { ConfirmButton } from '@glimstone/react/ConfirmButton'
import { FieldRow } from '@glimstone/react/FieldRow'
import { FieldRowGroup } from '@glimstone/react/FieldRowGroup'
import { PasswordField } from '@glimstone/react/PasswordField'
import { Window } from '@glimstone/react/Window'
import { useEffect, useState } from 'react'

import { IconDownload } from '../components/glyphs'
import { api, ApiError } from '../lib/api'
import { keyBand, type AppKey } from '../lib/appKey'
import { download } from '../lib/download'
import { errorText } from '../lib/errorText'
import { useT } from '../lib/i18n'
import { signIn, wantsSignIn, withPassword } from '../lib/signIn'
import { useToast } from '../lib/toast'

// The length from which a password is no longer called short, as the sign-in has it.
const MIN_PASSWORD = 12

/** How the install's key is kept, read again after every change of a password. Null until read, and where the engine does not say. */
export function useAppKey(): [AppKey | null, (key: AppKey) => void] {
  const [key, setKey] = useState<AppKey | null>(null)
  useEffect(() => {
    let live = true
    const read = () => void api.key().then((k) => live && setKey(k), () => undefined)
    read()
    const stop = signIn.subscribe(read)
    return () => {
      live = false
      stop()
    }
  }, [])
  return [key, setKey]
}

/**
 * Whether what ArrowLoop keeps is encrypted, with the recovery codes that
 * open it beside the password.
 *
 * @param signedOff nobody signed in, since the sign-in is off, so the codes wait for it.
 * @param passwordSet a password is set, though it may not have encrypted anything yet.
 */
export function Encryption({
  appKey,
  onKey,
  passwordSet,
  signedOff = false,
  hueIndex,
}: {
  appKey: AppKey
  onKey: (key: AppKey) => void
  passwordSet: boolean
  signedOff?: boolean
  hueIndex: number
}) {
  const { t, lang } = useT()
  const push = useToast()
  const [codes, setCodes] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)

  const band = keyBand(appKey, passwordSet)

  function make() {
    setBusy(true)
    withPassword(() => api.newKeyCodes())
      .then((made) => {
        setCodes(made.codes)
        onKey({ ...appKey, codes: made.codes.length })
      })
      .catch((e: Error) => {
        if (!wantsSignIn(e)) push(errorText(t, e), 'fail')
      })
      .finally(() => setBusy(false))
  }

  const wait = signedOff ? t('key.codesSignIn') : undefined
  return (
    <Card title={t('key.title')} hint={t('key.hint')} hueIndex={hueIndex} data-signin-card="encryption" data-new="one-password">
      <div className="glim-signin-tile-body">
        <div className={band.warn ? 'glim-backup-guard glim-backup-guard--warn' : 'glim-backup-guard'}>
          <Lock open={!appKey.sealed} />
          <div className="glim-backup-guard-text">
            <p className="glim-backup-guard-title">{t(band.title)}</p>
            <p className="glim-backup-guard-line">{t(band.line)}</p>
          </div>
        </div>
        {appKey.sealed && (
          <>
            <FieldRowGroup>
              <FieldRow
                label={t('signin.tile.twoFactor.codes')}
                hint={t('key.codesHint')}
                value={appKey.codes > 0 ? t('signin.tile.twoFactor.codesLeft', { count: appKey.codes }) : t('key.codesNone')}
              />
            </FieldRowGroup>
            <div className="glim-signin-tile-foot glim-empty-foot">
              {appKey.codes > 0 ? (
                <ConfirmButton
                  label={t('signin.tile.twoFactor.newCodes')}
                  labelKey="signIn.newCodes"
                  verb="overwrite"
                  text={componentText(lang).confirmButton}
                  busy={busy}
                  disabled={busy || signedOff}
                  onConfirm={make}
                />
              ) : (
                <Button label={t('key.codesNew')} labelKey="signIn.newCodes" busy={busy} disabled={busy || signedOff} title={wait} onClick={make} />
              )}
            </div>
          </>
        )}
      </div>
      {codes && <Codes codes={codes} onClose={() => setCodes(null)} />}
    </Card>
  )
}

function Codes({ codes, onClose }: { codes: string[]; onClose: () => void }) {
  const { t } = useT()
  const push = useToast()
  return (
    <Window
      title={t('signin.tile.twoFactor.codes')}
      text={{ cancel: t('confirm.cancel'), close: t('common.close') }}
      closeOnBackdrop={false}
      onClose={onClose}
      actions={[
        {
          label: t('signin.tile.twoFactor.copyCodes'),
          labelKey: 'signIn.copy',
          onClick: () => {
            void copyText(codes.join('\n')).then((ok) => ok && push(t('common.copied'), 'success'))
            return false
          },
        },
        {
          label: t('info.download'),
          labelKey: 'info.download',
          glyph: <IconDownload />,
          onClick: () => {
            download('arrowloop-codes.txt', codes.join('\n') + '\n')
            return false
          },
        },
        { label: t('signin.tile.twoFactor.codesSaved'), labelKey: 'signIn.confirm', primary: true, wayOut: true },
      ]}
    >
      <div className="glim-signin-tile-body">
        <p className="glim-signin-tile-text">{t('key.codesText')}</p>
        <ul className="glim-signin-tile-codes" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
          {codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
      </div>
    </Window>
  )
}

/** GlimStone's backup lock, with the shackle off while nothing is locked. */
function Lock({ open }: { open: boolean }) {
  return (
    <svg className="glim-backup-lock" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path d={open ? 'M7 10V6a5 5 0 0 1 9.6-2' : 'M7 10V7a5 5 0 0 1 10 0v3'} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <rect x="4" y="10" width="16" height="12" rx="2.5" fill="currentColor" />
    </svg>
  )
}

/** The password of an app without a sign-in, the desktop window. */
export function AppPassword({ appKey, onKey, hueIndex }: { appKey: AppKey; onKey: (key: AppKey) => void; hueIndex: number }) {
  const { t, lang } = useT()
  const push = useToast()
  const [form, setForm] = useState<'set' | 'remove' | null>(null)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const field = componentText(lang).passwordField
  const eye = { ...field, show: t('secret.show'), hide: t('secret.hide') }
  const had = appKey.sealed

  function show(which: typeof form) {
    setForm(which)
    setCurrent('')
    setNext('')
    setConfirmed(false)
    setRefused(null)
  }

  function send(password: string) {
    setBusy(true)
    setRefused(null)
    api
      .setAppPassword(current, password)
      .then((key) => {
        onKey(key)
        show(null)
      })
      .catch((e: Error) => {
        if (e instanceof ApiError && e.code === 'wrongPassword') setRefused(t('signin.tile.password.wrongCurrent'))
        else push(errorText(t, e), 'fail')
      })
      .finally(() => setBusy(false))
  }

  const cancel = <Button label={t('confirm.cancel')} labelKey="confirm.cancel" onClick={() => show(null)} />
  return (
    <Card title={t('login.password')} hint={t('appPassword.hint')} hueIndex={hueIndex} data-signin-card="password">
      <form
        className="glim-signin-tile-body"
        onSubmit={(e) => {
          e.preventDefault()
          if (form === 'set' && confirmed && (!had || current)) send(next)
          if (form === 'remove' && current) send('')
        }}
      >
        <FieldRowGroup>
          {form === null && <FieldRow label={t('login.password')} value={had ? t('signin.tile.password.set') : t('signin.tile.password.none')} />}
          {form !== null && had && (
            <FieldRow label={t('password.current')}>
              <PasswordField
                autoComplete="current-password"
                value={current}
                text={eye}
                error={refused ?? undefined}
                onChange={(e) => {
                  setCurrent(e.target.value)
                  setRefused(null)
                }}
              />
            </FieldRow>
          )}
          {form === 'set' && (
            <FieldRow label={t('password.new')}>
              <PasswordField
                confirm
                value={next}
                text={eye}
                note={signInShortHint(t('password.longerIsSafer', { count: '{min}' }), next, MIN_PASSWORD)}
                onChange={(e) => setNext(e.target.value)}
                onConfirmedChange={setConfirmed}
              />
            </FieldRow>
          )}
        </FieldRowGroup>
        {form === 'remove' && <p className="glim-signin-tile-text">{t('appPassword.removeText')}</p>}
        <div className="glim-signin-tile-foot glim-empty-foot">
          {form === null && had && <Button label={t('password.remove')} labelKey="password.remove" onClick={() => show('remove')} />}
          {form === null && (
            <Button
              label={t(had ? 'signin.tile.password.change' : 'signin.tile.password.add')}
              labelKey={had ? 'signIn.edit' : 'password.saveFirst'}
              onClick={() => show('set')}
            />
          )}
          {form !== null && cancel}
          {form === 'set' && (
            <Button
              type="submit"
              tone="accent"
              label={t('signin.tile.password.save')}
              labelKey="password.saveFirst"
              busy={busy}
              disabled={busy || !confirmed || (had && !current)}
            />
          )}
          {form === 'remove' && (
            <Button type="submit" label={t('password.remove')} labelKey="password.remove" busy={busy} disabled={busy || !current} />
          )}
        </div>
      </form>
    </Card>
  )
}
