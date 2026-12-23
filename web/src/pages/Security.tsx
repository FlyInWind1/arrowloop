import type { SignInTileCard } from '@glimstone/core'
import { IDENTITY_PROVIDERS } from '@glimstone/core/identityProviders'
import { Card } from '@glimstone/react/Card'
import { SignInTile } from '@glimstone/react/SignInTile'
import { useEffect, useMemo, useState } from 'react'

import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { NO_SIGN_IN, arrivalCode, dropArrival, signIn } from '../lib/signIn'
import { tileText } from '../lib/signInWords'
import { useToast } from '../lib/toast'
import { AppPassword, Encryption, useAppKey } from './Encryption'
import { HostsCard } from './HostsCard'

// One account with one role, so the accounts card stays out.
const CARDS: SignInTileCard[] = ['askPassword', 'twoFactor', 'passkeys', 'sessions', 'tokens']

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

/**
 * The ways in, as GlimStone's sign-in tile draws them on the kit's sign-in.
 * While ARROWLOOP_PASSWORD_HASH sets the password, the interface neither
 * changes nor removes it, so its card says where it comes from instead. With
 * the sign-in turned off nobody may change the ways in, so only its switch is
 * left.
 */
export function Security() {
  const { t, lang } = useT()
  const push = useToast()
  const text = useMemo(() => tileText(t, lang), [t, lang])
  const [can, setCan] = useState<{ fromEnv: boolean; ownPassword: boolean } | null>(null)
  const access = useAccess()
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
        <div className="glim-signin-tile text-body">
          <AppPassword appKey={appKey} onKey={setAppKey} hueIndex={0} />
          <Encryption appKey={appKey} onKey={setAppKey} passwordSet={appKey.sealed} hueIndex={1} />
        </div>
      )
    )
  }
  if (access === null) return null
  const { fromEnv } = can
  const { via, hasServices } = access
  const open = via === 'open'
  const signedOff = via === NO_SIGN_IN
  const encryption = (hueIndex: number) =>
    appKey && <Encryption appKey={appKey} onKey={setAppKey} passwordSet={!open} signedOff={signedOff} hueIndex={hueIndex} />
  const tile = (cards: SignInTileCard[], hueStart: number) => (
    <SignInTile
      api={signIn}
      text={text}
      lang={lang}
      app="ArrowLoop"
      providers={IDENTITY_PROVIDERS}
      cards={cards}
      scopes={['read', 'all']}
      notify={push}
      arrived={arrived}
      labelKeys={LABEL_KEYS}
      hueStart={hueStart}
    />
  )
  const cards: SignInTileCard[] = hasServices ? [...CARDS, 'services'] : CARDS
  const signInSwitch = (hueIndex: number) => <div data-new="sign-in-switch">{tile(['signIn'], hueIndex)}</div>
  if (signedOff) {
    return (
      <div className="glim-signin-tile text-body">
        {signInSwitch(0)}
        {encryption(1)}
        <HostsCard hueIndex={2} />
      </div>
    )
  }
  return (
    <div className="glim-signin-tile text-body" data-new="login-reset">
      {fromEnv && (
        <Card title={text.password.title} hueIndex={0} data-signin-card="password">
          <p className="glim-signin-tile-text">{t('password.env')}</p>
        </Card>
      )}
      <div className="glim-signin-tile" data-new="sign-in">
        {!fromEnv && tile(['password'], 0)}
        {!open && signInSwitch(1)}
        {encryption(2)}
        {/* With one account nobody needs a sign-in service, but one that is set up can only be turned off here. */}
        {tile(cards, 3)}
        <HostsCard hueIndex={3 + cards.length} />
      </div>
    </div>
  )
}

/** How whoever looks at the page came in and whether a sign-in service is set up, read again after every change on the tile. */
function useAccess(): { via: string; hasServices: boolean } | null {
  const [access, setAccess] = useState<{ via: string; hasServices: boolean } | null>(null)
  useEffect(() => {
    let live = true
    const read = async () => {
      const [me, services] = await Promise.all([signIn.me(), signIn.services()])
      if (live) setAccess({ via: me.ok ? me.value.via : '', hasServices: services.ok && services.value.length > 0 })
    }
    void read()
    const stop = signIn.subscribe(() => void read())
    return () => {
      live = false
      stop()
    }
  }, [])
  return access
}
