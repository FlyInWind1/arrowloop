import { SignInCard } from '@glimstone/react/SignInCard'
import { useEffect } from 'react'

import { LOGO_GOLD, LogoMark } from '../components/LogoMark'
import { api, type ApiError, type StartSecret } from '../lib/api'
import { errorText } from '../lib/errorText'
import { useT, type TranslationKey } from '../lib/i18n'
import { signIn } from '../lib/signIn'
import { LOGO_MARK, storedScene } from '../lib/signInScene'
import { cardText } from '../lib/signInWords'
import { followDevice, storedTheme } from '../lib/themeSetting'

const WORDS: Record<StartSecret, Record<'waiting' | 'open' | 'opening' | 'wrong', TranslationKey>> = {
  key: { waiting: 'startLock.waiting', open: 'startLock.open', opening: 'startLock.opening', wrong: 'startLock.wrong' },
  targets: { waiting: 'targetsLock.waiting', open: 'targetsLock.open', opening: 'targetsLock.opening', wrong: 'login.wrong' },
}

/**
 * The page of an engine that cannot start before somebody opens its settings
 * after a move to another machine, or its targets. It is drawn as the sign-in
 * page, which comes after it where the app asks for one.
 */
export function StartUnlock({ what, onOpen }: { what: StartSecret; onOpen: () => void }) {
  const { t, lang } = useT()
  const words = WORDS[what]

  useEffect(() => followDevice(storedTheme()), [])

  async function open({ password }: { password: string }) {
    try {
      await api.openStart(what, password)
    } catch (e) {
      return { error: (e as ApiError).code === 'startSecret' ? t(words.wrong) : errorText(t, e) }
    }
    if (!(await passed(what))) return { error: t('login.failed') }
    onOpen()
    return { ok: true }
  }

  return (
    <SignInCard
      logo={<LogoMark size={64} style={{ color: LOGO_GOLD }} />}
      appName="ArrowLoop"
      text={{
        ...cardText(t, lang),
        ...(what === 'key' && { password: t('startLock.secret') }),
        signIn: t(words.open),
        signingIn: t(words.opening),
      }}
      labelKeys={{ signIn: words.open }}
      note={t(words.waiting)}
      idPrefix="start"
      scene={storedScene()}
      mark={LOGO_MARK}
      className="min-h-[calc(100dvh-var(--window-bar))]"
      onSignIn={open}
    />
  )
}

/** Waits until the engine behind the page started, or asks for something else. */
async function passed(what: StartSecret): Promise<boolean> {
  for (let i = 0; i < 120; i++) {
    const r = await signIn.options()
    if (r.ok && (r.value as { waitsFor?: StartSecret }).waitsFor !== what) return true
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  return false
}
