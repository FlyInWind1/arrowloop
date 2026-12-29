import { componentText } from '@glimstone/core'
import { AppPasswordCard } from '@glimstone/react/AppPasswordCard'
import { EncryptionCard } from '@glimstone/react/EncryptionCard'
import { useEffect, useState } from 'react'

import { api, ApiError } from '../lib/api'
import type { AppKey } from '../lib/appKey'
import { download } from '../lib/download'
import { errorText } from '../lib/errorText'
import { useT } from '../lib/i18n'
import { signIn, signInSettled, withPassword } from '../lib/signIn'
import { useToast } from '../lib/toast'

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

interface KeyCard {
  appKey: AppKey
  onKey: (key: AppKey) => void
  hueIndex: number
}

/**
 * Whether what ArrowLoop keeps is encrypted, with the recovery codes that
 * open it beside the password.
 *
 * @param passwordSet a password is set, though it may not have encrypted anything yet.
 * @param signedOff nobody signs in here, so new codes ask for the password.
 * @param oneSetOfCodes there is a sign-in, and the codes get somebody through it too.
 */
export function Encryption({
  appKey,
  onKey,
  hueIndex,
  passwordSet,
  signedOff,
  oneSetOfCodes,
}: KeyCard & { passwordSet: boolean; signedOff?: boolean; oneSetOfCodes?: boolean }) {
  const { t, lang } = useT()
  const push = useToast()

  async function newCodes(password?: string) {
    try {
      const { codes } = await withPassword(() => api.newKeyCodes(password))
      onKey({ ...appKey, codes: codes.length })
      return codes
    } catch (e) {
      if (signInSettled(e)) return null
      if (e instanceof ApiError && (e.code === 'wrongPassword' || e.code === 'throttled')) return e.code
      throw new Error(errorText(t, e))
    }
  }

  return (
    <div data-new="one-password">
      <div data-new="one-code-set">
        <EncryptionCard
          encryption={appKey}
          passwordSet={passwordSet}
          signedOff={signedOff}
          oneSetOfCodes={oneSetOfCodes}
          onNewCodes={newCodes}
          onDownload={download}
          notify={push}
          text={componentText(lang).encryptionCard}
          app="ArrowLoop"
          hueIndex={hueIndex}
        />
      </div>
    </div>
  )
}

/** The password of an app without a sign-in, the desktop window. */
export function AppPassword({ appKey, onKey, hueIndex }: KeyCard) {
  const { t, lang } = useT()
  const push = useToast()

  async function change(current: string, next: string) {
    try {
      onKey(await api.setAppPassword(current, next))
    } catch (e) {
      if (e instanceof ApiError && e.code === 'wrongPassword') return 'wrongPassword'
      throw new Error(errorText(t, e))
    }
  }

  return (
    <AppPasswordCard
      passwordSet={appKey.sealed}
      onPassword={change}
      notify={push}
      text={componentText(lang).appPasswordCard}
      app="ArrowLoop"
      hueIndex={hueIndex}
    />
  )
}
