import { SignInCard } from '@glimstone/react/SignInCard'
import { useEffect } from 'react'

import { LOGO_GOLD, LogoMark } from '../components/LogoMark'
import { api } from '../lib/api'
import { errorText } from '../lib/errorText'
import { useT } from '../lib/i18n'
import { signIn } from '../lib/signIn'
import { cardText } from '../lib/signInWords'
import { followDevice, storedTheme } from '../lib/themeSetting'

/**
 * The page of an engine that cannot start before somebody types the password
 * its targets are locked with. It is drawn as the sign-in page, which comes
 * after it where the app has a password of its own.
 */
export function TargetsUnlock({ onOpen }: { onOpen: () => void }) {
  const { t, lang } = useT()

  useEffect(() => followDevice(storedTheme()), [])

  async function open({ password }: { password: string }) {
    try {
      await api.openTargets(password)
    } catch (e) {
      return { error: errorText(t, e) }
    }
    if (!(await started())) return { error: t('login.failed') }
    onOpen()
    return { ok: true }
  }

  return (
    <SignInCard
      logo={<LogoMark size={64} style={{ color: LOGO_GOLD }} />}
      appName="ArrowLoop"
      text={{ ...cardText(t, lang), signIn: t('targetsLock.open'), signingIn: t('targetsLock.opening') }}
      labelKeys={{ signIn: 'targetsLock.open' }}
      note={t('targetsLock.waiting')}
      idPrefix="targets"
      className="min-h-[calc(100dvh-var(--window-bar))]"
      onSignIn={open}
    />
  )
}

/** Waits for the engine behind the page, which starts once the targets are open. */
async function started(): Promise<boolean> {
  for (let i = 0; i < 120; i++) {
    const r = await signIn.options()
    if (r.ok && !('targetsLocked' in r.value)) return true
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  return false
}
