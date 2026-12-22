import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

import { signOutHere } from '../lib/signIn'
import { hueVars } from '../lib/appearance'
import { useT } from '../lib/i18n'
import { useModal } from '../lib/modal'
import { barDestinations, moreDestinations, onDestination, type NavCounts, type NavDestination, type NavExtras } from '../lib/navModel'
import { Link } from '../lib/router'
import { IconMore, IconSignOut } from './glyphs'
import { NavCount } from './NavCount'
import { useRainbow } from './Shell'

/**
 * The rail of a narrow window: four places and More along the bottom, where a
 * thumb reaches them. It is a card inset from the edges like the rail, 48px
 * high, which holds a glyph but not a glyph over its word, so every place shows
 * its glyph alone and keeps its word as its name.
 */
const slotBase =
  'glim-nav-row glim-hue glim-hue-icon flex h-full min-w-0 flex-1 items-center justify-center rounded-control'

function slotClass(active: boolean): string {
  return `${slotBase} ${active ? 'glim-active' : 'text-stone-textMuted'}`
}

function SlotFace({ icon, label, count }: { icon: ReactNode; label: string; count?: number }) {
  return (
    <>
      <span className="relative flex h-5 w-5 items-center justify-center [&_svg]:h-5 [&_svg]:w-5">
        {icon}
        {count ? <NavCount value={count} quiet className="absolute -end-3 -top-1.5" /> : null}
      </span>
      <span className="sr-only">{label}</span>
    </>
  )
}

export function BottomBar({
  extras,
  counts,
  pathname,
  signOut,
}: {
  extras: NavExtras
  counts: NavCounts
  pathname: string
  signOut: boolean
}) {
  const { t } = useT()
  useRainbow()
  const [open, setOpen] = useState(false)
  const moreButton = useRef<HTMLButtonElement>(null)
  const slots = barDestinations(extras)
  const more = moreDestinations(extras)
  // Filled for the pages its buttons lead to, so somebody on one of them still
  // sees where they are.
  const moreActive = more.some((d) => onDestination(pathname, d))

  // A tap on the current place scrolls back to its top instead of stacking a
  // second history entry for the same page.
  const tap = (e: MouseEvent, d: NavDestination) => {
    if (pathname !== d.to) return
    e.preventDefault()
    document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <nav aria-label={t('nav.label')} className="shrink-0 pt-2">
      <div data-new="navigation" className="glim-sidebar flex h-12 gap-1 p-1">
        {slots.map((d, i) => {
          const active = onDestination(pathname, d)
          const label = t(d.labelKey)
          const count = d.count ? counts[d.count] : 0
          const Icon = d.icon
          return (
            <Link
              key={d.to}
              to={d.to}
              onClick={(e) => tap(e, d)}
              aria-current={active ? 'page' : undefined}
              aria-label={count ? `${label}, ${count}` : undefined}
              title={label}
              className={slotClass(active)}
              style={hueVars(i) as CSSProperties}
            >
              <SlotFace icon={<Icon />} label={label} count={count} />
            </Link>
          )
        })}
        <button
          ref={moreButton}
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={open}
          data-new-way="more"
          aria-current={moreActive ? 'true' : undefined}
          title={t('nav.more')}
          className={slotClass(moreActive)}
          style={hueVars(slots.length) as CSSProperties}
        >
          <SlotFace icon={<IconMore />} label={t('nav.more')} />
        </button>
      </div>
      {open && (
        <MoreColumn
          places={more}
          counts={counts}
          pathname={pathname}
          signOut={signOut}
          hueOffset={slots.length + 1}
          opener={moreButton}
          onClose={() => setOpen(false)}
        />
      )}
    </nav>
  )
}

/**
 * The places without a slot, each a button of its own in a column above More,
 * the last place nearest the thumb. Sign out stands at the top, farthest from
 * it, since a narrow window has no rail to carry it.
 */
function MoreColumn({
  places,
  counts,
  pathname,
  signOut,
  hueOffset,
  opener,
  onClose,
}: {
  places: NavDestination[]
  counts: NavCounts
  pathname: string
  signOut: boolean
  /** Where the places continue the bar's palette, so no colour shows twice. */
  hueOffset: number
  /** The More button, where the focus goes back to; a tap does not always focus it. */
  opener: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  const { t } = useT()
  const column = useRef<HTMLDivElement>(null)
  const firstPlace = useRef<HTMLAnchorElement>(null)

  // The first place takes the focus rather than sign out above it, which a
  // stray Enter would otherwise trigger.
  useModal(column, onClose, { focus: 'keep', returnTo: opener })
  useEffect(() => firstPlace.current?.focus(), [])

  const pill = 'al-rise flex h-12 max-w-full items-center gap-2.5 rounded-pill ps-4 pe-[18px] text-body shadow-xl'
  // Counted from the bar up, so the button nearest the thumb rises first.
  const rise = (fromBar: number) => ({ '--rise-i': fromBar }) as CSSProperties

  return createPortal(
    <div className="fixed inset-0 z-50">
      <div aria-hidden className="glim-fade absolute inset-0 bg-black/50" onClick={onClose} />
      <div
        ref={column}
        role="dialog"
        aria-modal="true"
        aria-label={t('nav.more')}
        data-nav-rail
        className="absolute end-3.5 bottom-[calc(var(--page-gutter)+3.75rem)] flex flex-col gap-2.5"
      >
        {signOut && (
          <button
            type="button"
            onClick={signOutHere}
            className={`${pill} bg-stone-surface text-stone-textMuted hover:bg-hover`}
            style={rise(places.length)}
          >
            <span className="flex h-5 w-5 items-center justify-center [&_svg]:h-5 [&_svg]:w-5">
              <IconSignOut />
            </span>
            <span className="min-w-0 grow truncate text-start">{t('login.logout')}</span>
          </button>
        )}
        {places.map((d, i) => {
          const active = onDestination(pathname, d)
          const count = d.count ? counts[d.count] : 0
          const Icon = d.icon
          return (
            <Link
              key={d.to}
              to={d.to}
              onClick={onClose}
              ref={i === 0 ? firstPlace : undefined}
              aria-current={active ? 'page' : undefined}
              className={`${pill} glim-hue glim-hue-icon ${active ? 'glim-active al-chosen' : 'bg-stone-surface text-stone-text hover:bg-hover'}`}
              style={{ ...hueVars(hueOffset + i), ...rise(places.length - 1 - i) }}
            >
              <span className="flex h-5 w-5 items-center justify-center [&_svg]:h-5 [&_svg]:w-5">
                <Icon />
              </span>
              <span className="min-w-0 grow truncate">{t(d.labelKey)}</span>
              {count > 0 && <NavCount value={count} />}
            </Link>
          )
        })}
      </div>
    </div>,
    document.body,
  )
}
