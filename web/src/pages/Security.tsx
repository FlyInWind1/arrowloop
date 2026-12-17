import type { SignInTileCard, SignInTileText } from '@glimstone/core'
import { IDENTITY_PROVIDERS } from '@glimstone/core/identityProviders'
import { Button } from '@glimstone/react/Button'
import { Card } from '@glimstone/react/Card'
import { EmptyState } from '@glimstone/react/EmptyState'
import { SignInTile } from '@glimstone/react/SignInTile'
import { useEffect, useMemo, useState } from 'react'

import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { arrivalCode, dropArrival, signIn } from '../lib/signIn'
import { tileText } from '../lib/signInWords'
import { useToast } from '../lib/toast'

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
 * greyed, so it is clear what setting one opens up.
 */
export function Security() {
  const { t, lang } = useT()
  const push = useToast()
  const text = useMemo(() => tileText(t, lang), [t, lang])
  const [fromEnv, setFromEnv] = useState<boolean | null>(null)
  const open = useOpen()
  // What a test sign-in came back with, which lands on this tile.
  const [arrived] = useState(arrivalCode)

  useEffect(dropArrival, [])
  useEffect(() => {
    api.capabilities().then(
      (can) => setFromEnv(can.passwordFromEnv === true),
      () => setFromEnv(false),
    )
  }, [])

  if (fromEnv === null || open === null) return null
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
        {fromEnv && tile(CARDS.filter((c) => c !== 'password'), 1)}
        {!fromEnv && !open && tile(CARDS, 0)}
        {!fromEnv && open && (
          <>
            {tile(['password'], 0)}
            {WAITING.map((w, i) => (
              <Card key={w.card} title={text[w.card].title} hint={text[w.card].hint} hueIndex={i + 1} data-signin-card={w.card}>
                <div className="glim-signin-tile-body">
                  <EmptyState nested art={w.art} title={text.needsPassword.title} />
                  <div className="glim-signin-tile-foot glim-empty-foot">
                    <Button label={w.button(text)} labelKey={w.labelKey} disabled title={text.needsPassword.title} />
                  </div>
                </div>
              </Card>
            ))}
            {tile(['tokens', 'services'], WAITING.length + 1)}
          </>
        )}
      </div>
    </div>
  )
}

/** Whether ArrowLoop has no password yet, read again after every change on the tile. */
function useOpen(): boolean | null {
  const [open, setOpen] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    const read = () => void signIn.me().then((r) => live && setOpen(r.ok && r.value.via === 'open'))
    read()
    const stop = signIn.subscribe(read)
    return () => {
      live = false
      stop()
    }
  }, [])
  return open
}
