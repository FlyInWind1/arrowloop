import { useEffect, useRef } from 'react'

import { useT } from '../lib/i18n'
import { barDestinations, destinations, type NavExtras } from '../lib/navModel'
import { navigate } from '../lib/router'
import { signOutHere } from '../lib/signIn'
import { IconBack, IconGear, IconSignOut } from './glyphs'
import { IconAction } from './IconAction'
import { LOGO_GOLD, LogoMark } from './LogoMark'

/**
 * The title row of a narrow window, as the phone app has it. A place of the
 * bar carries the mark, its name and the gear that opens the settings. The
 * settings and the places they start with carry the way back instead. A page
 * with a head of its own gets no row.
 */
export function TopBar({ extras, pathname, signOut }: { extras: NavExtras; pathname: string; signOut: boolean }) {
  const { t } = useT()
  const onBar = barDestinations(extras).some((d) => d.to === pathname)
  const settings = pathname === '/settings'
  const place = destinations(extras).find((d) => d.to === pathname)

  // The last place of the bar is where the settings lead back to. The other
  // pages lead back to whichever of the two they were opened from.
  const lastPlace = useRef(barDestinations(extras)[0].to)
  const opener = useRef('/settings')
  useEffect(() => {
    if (onBar) lastPlace.current = pathname
    if (onBar || settings) opener.current = pathname
  }, [onBar, settings, pathname])

  if (!place) return null
  return (
    <header className="mb-[var(--page-gutter)] flex h-12 shrink-0 items-center gap-3">
      {onBar ? (
        <LogoMark size={36} style={{ color: LOGO_GOLD }} className="shrink-0" />
      ) : (
        <IconAction
          title={t('preview.back')}
          labelKey="preview.back"
          size="key"
          className="glim-glyph-only flex-none"
          onClick={() => navigate(settings ? lastPlace.current : opener.current)}
        >
          <IconBack />
        </IconAction>
      )}
      <h1 className="min-w-0 flex-1 truncate text-status font-semibold text-stone-text">{t(place.labelKey)}</h1>
      {onBar && (
        <span data-new-way="settings" className="flex">
          <IconAction title={t('nav.settings')} labelKey="nav.settings" size="key" className="glim-glyph-only flex-none" onClick={() => navigate('/settings')}>
            <IconGear />
          </IconAction>
        </span>
      )}
      {settings && signOut && (
        <IconAction title={t('login.logout')} labelKey="login.logout" size="key" className="glim-glyph-only flex-none" onClick={signOutHere}>
          <IconSignOut />
        </IconAction>
      )}
    </header>
  )
}
