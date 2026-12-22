import type { SignInSettings, SignInTileCard, SignInTileText } from '@glimstone/core'
import { IDENTITY_PROVIDERS } from '@glimstone/core/identityProviders'
import { Button } from '@glimstone/react/Button'
import { Card } from '@glimstone/react/Card'
import { EmptyState } from '@glimstone/react/EmptyState'
import { FieldRow } from '@glimstone/react/FieldRow'
import { SignInTile } from '@glimstone/react/SignInTile'
import { Toggle } from '@glimstone/react/Toggle'
import { useEffect, useMemo, useState } from 'react'

import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { NO_SIGN_IN, arrivalCode, dropArrival, signIn } from '../lib/signIn'
import { errorWords, tileText } from '../lib/signInWords'
import { useToast } from '../lib/toast'
import { AppPassword, Encryption, useAppKey } from './Encryption'

// One account with one role, so the accounts card stays out.
const CARDS: SignInTileCard[] = ['password', 'askPassword', 'twoFactor', 'passkeys', 'sessions', 'tokens', 'services']

// Keys the glyph rules know, by what each of the tile's buttons does.
const LABEL_KEYS = {
  change: 'signIn.edit',
  setPassword: 'password.saveFirst',
  removePassword: 'password.remove',
  savePassword: 'password.saveFirst',
  setUp: 'signIn.setUp',
  newCodes: 'signIn.newCodes',
  turnOff: 'signIn.turnOff',
  copy: 'signIn.copy',
  confirm: 'signIn.confirm',
  add: 'signIn.add',
  rename: 'signIn.edit',
  remove: 'signIn.remove',
  end: 'signIn.end',
  endOthers: 'signIn.end',
  createToken: 'signIn.add',
  revoke: 'signIn.revoke',
  addService: 'signIn.add',
  test: 'signIn.test',
  edit: 'signIn.edit',
  turnOn: 'signIn.service',
  save: 'signIn.save',
  block: 'signIn.turnOff',
  unblock: 'signIn.setUp',
  passkey: 'signIn.passkey',
  token: 'signIn.token',
  account: 'signIn.account',
  laptop: 'deviceLaptop',
  phone: 'devicePhone',
  service: 'signIn.service',
  forward: 'signIn.forward',
}

// The cards that wait for a password, with the button each one greys out then.
const WAITING = [
  { card: 'twoFactor', button: (text: SignInTileText) => text.twoFactor.setUp, labelKey: LABEL_KEYS.setUp, art: 'signin-two-factor-waiting' },
  { card: 'passkeys', button: (text: SignInTileText) => text.passkeys.add, labelKey: LABEL_KEYS.add, art: 'signin-passkeys-waiting' },
  { card: 'sessions', button: (text: SignInTileText) => text.sessions.endOthers, labelKey: LABEL_KEYS.endOthers, art: 'signin-sessions-waiting' },
] as const

/**
 * The ways in, as GlimStone's sign-in tile draws them on the kit's sign-in.
 * While ARROWLOOP_PASSWORD_HASH sets the password, the interface neither
 * changes nor removes it, so its card says where it comes from instead.
 * Without any password the cards that need one still show their button,
 * greyed, so it is clear what setting one opens up. With the sign-in turned
 * off nobody may change the ways in, so only its switch is left.
 */
export function Security() {
  const { t, lang } = useT()
  const push = useToast()
  const text = useMemo(() => tileText(t, lang), [t, lang])
  const [can, setCan] = useState<{ fromEnv: boolean; ownPassword: boolean } | null>(null)
  const via = useVia()
  const [appKey, setAppKey] = useAppKey()
  // What a test sign-in came back with, which lands on this tile.
  const [arrived] = useState(arrivalCode)

  useEffect(dropArrival, [])
  useEffect(() => {
    api.capabilities().then(
      (c) => setCan({ fromEnv: c.passwordFromEnv === true, ownPassword: c.ownPassword === true }),
      () => setCan({ fromEnv: false, ownPassword: false }),
    )
  }, [])

  if (can === null) return null
  if (can.ownPassword) {
    return (
      appKey && (
        <div className="glim-signin-tile">
          <AppPassword appKey={appKey} onKey={setAppKey} hueIndex={0} />
          <Encryption appKey={appKey} onKey={setAppKey} passwordSet={appKey.sealed} hueIndex={1} />
        </div>
      )
    )
  }
  if (via === null) return null
  const { fromEnv } = can
  const open = via === 'open'
  const signedOff = via === NO_SIGN_IN
  const encryption = (hueIndex: number) =>
    appKey && <Encryption appKey={appKey} onKey={setAppKey} passwordSet={!open} signedOff={signedOff} hueIndex={hueIndex} />
  if (signedOff) {
    return (
      <div className="glim-signin-tile">
        <SignInSwitch hueIndex={0} />
        {encryption(1)}
      </div>
    )
  }
  const tile = (cards: SignInTileCard[], hueStart: number) => (
    <SignInTile
      api={signIn}
      text={text}
      lang={lang}
      providers={IDENTITY_PROVIDERS}
      cards={cards}
      scopes={['read', 'all']}
      notify={push}
      arrived={arrived}
      labelKeys={LABEL_KEYS}
      hueStart={hueStart}
    />
  )
  return (
    <div className="glim-signin-tile" data-new="login-reset">
      {fromEnv && (
        <Card title={text.password.title} hueIndex={0} data-signin-card="password">
          <p className="glim-signin-tile-text">{t('password.env')}</p>
        </Card>
      )}
      <div className="glim-signin-tile" data-new="sign-in">
        {!fromEnv && tile(['password'], 0)}
        {!open && <SignInSwitch hueIndex={1} />}
        {encryption(2)}
        {!open && tile(CARDS.filter((c) => c !== 'password'), 3)}
        {open && (
          <>
            {WAITING.map((w, i) => (
              <Card key={w.card} title={text[w.card].title} hint={text[w.card].hint} hueIndex={i + 3} data-signin-card={w.card}>
                <div className="glim-signin-tile-body">
                  <EmptyState nested art={w.art} title={text.needsPassword.title} />
                  <div className="glim-signin-tile-foot glim-empty-foot">
                    <Button label={w.button(text)} labelKey={w.labelKey} disabled title={text.needsPassword.title} />
                  </div>
                </div>
              </Card>
            ))}
            {tile(['tokens', 'services'], WAITING.length + 3)}
          </>
        )}
      </div>
    </div>
  )
}

/** The kit's settings with the switch GlimStone's client does not list yet. */
type SwitchSettings = SignInSettings & { signIn?: boolean }

/**
 * Whether ArrowLoop asks who comes in. Turning it off wants the password
 * first, and turning it on leads to the sign-in page.
 */
function SignInSwitch({ hueIndex }: { hueIndex: number }) {
  const { t } = useT()
  const push = useToast()
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    const read = () =>
      void signIn.settings().then((r) => {
        if (live && r.ok) setOn((r.value as SwitchSettings).signIn ?? null)
      })
    read()
    const stop = signIn.subscribe(read)
    return () => {
      live = false
      stop()
    }
  }, [])

  if (on === null) return null
  const change = (next: boolean) =>
    void signIn.changeSettings({ signIn: next } as Partial<SwitchSettings>).then((r) => {
      if (r.ok) setOn(next)
      else if (r.error !== 'cancelled' && r.error !== 'signInAgain') push(errorWords(t)[r.error] ?? t('login.failed'), 'fail')
    })
  return (
    <Card title={t('signInSwitch.title')} hueIndex={hueIndex} data-signin-card="signIn" data-new="sign-in-switch">
      <div className="glim-signin-tile-body">
        <FieldRow label={t('signInSwitch.label')} hint={t('signInSwitch.hint')}>
          <Toggle checked={on} onChange={change} />
        </FieldRow>
        {!on && <p className="glim-signin-tile-text">{t('signInSwitch.off')}</p>}
      </div>
    </Card>
  )
}

/** How whoever looks at the page came in, read again after every change on the tile. */
function useVia(): string | null {
  const [via, setVia] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const read = () => void signIn.me().then((r) => live && setVia(r.ok ? r.value.via : ''))
    read()
    const stop = signIn.subscribe(read)
    return () => {
      live = false
      stop()
    }
  }, [])
  return via
}
