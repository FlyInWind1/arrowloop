import { CopyField } from '@glimstone/react/CopyField'
import { SignInCard } from '@glimstone/react/SignInCard'
import { useEffect, useState } from 'react'

import { IconRetry } from '../components/glyphs'
import { LOGO_GOLD, LogoMark } from '../components/LogoMark'
import { Button } from '../lib/glimstone/Button'
import { InfoBubble } from '../lib/glimstone/InfoBubble'
import { useT } from '../lib/i18n'
import { LOGO_MARK, storedScene } from '../lib/signInScene'
import { cardText } from '../lib/signInWords'
import { followDevice, storedTheme } from '../lib/themeSetting'

/** How often the page asks by itself whether the name is allowed. */
const AGAIN_MS = 5000

/**
 * The page under a host name nobody allowed, while nobody has to sign in. It
 * is drawn as the sign-in page and opens the app once the name is allowed.
 *
 * @param onAgain asks once more, and answers whether the app opened.
 */
export function UnknownHost({ host, onAgain }: { host: string; onAgain: () => Promise<boolean> }) {
  const { t, lang } = useT()
  const [asking, setAsking] = useState(false)
  const [still, setStill] = useState(false)

  useEffect(() => followDevice(storedTheme()), [])
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) void onAgain()
    }, AGAIN_MS)
    return () => clearInterval(timer)
  }, [onAgain])

  async function again() {
    setAsking(true)
    setStill(false)
    if (await onAgain()) return
    setAsking(false)
    setStill(true)
  }

  return (
    <SignInCard
      logo={<LogoMark size={64} style={{ color: LOGO_GOLD }} />}
      appName="ArrowLoop"
      text={cardText(t, lang)}
      scene={storedScene()}
      mark={LOGO_MARK}
      className="min-h-[calc(100dvh-var(--window-bar))]"
      autoFocus={false}
      onSignIn={async () => ({ ok: true })}
      step={
        <div className="glim-signin-form">
          <h2 className="break-words text-body font-semibold text-stone-text">{t('hosts.unknown', { host })}</h2>
          <p className="text-body text-stone-text">{t('hosts.why')}</p>
          <p className="break-words text-body text-stone-text">{t('hosts.how', { host })}</p>
          <div className="flex flex-col gap-1.5">
            <span className="glim-eyebrow flex items-center gap-1.5">
              {t('hosts.command')}
              <InfoBubble tip={t('hosts.commandHint')} />
            </span>
            <CopyField
              value={`arrowloop allow-host ${host}`}
              label={t('hosts.command')}
              width="fill"
              text={{ copy: t('common.copy'), copied: t('common.copied') }}
            />
          </div>
          {still && (
            <p className="glim-signin-note break-words" role="status">
              {t('hosts.still', { host })}
            </p>
          )}
          <Button label={t('pick.retry')} labelKey="pick.retry" glyph={<IconRetry />} tone="accent" busy={asking} onClick={() => void again()} />
        </div>
      }
    />
  )
}
