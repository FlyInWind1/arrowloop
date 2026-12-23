import type { CSSProperties, MouseEvent, ReactNode } from 'react'

import { hueVars } from '../lib/appearance'
import { useT } from '../lib/i18n'
import { barDestinations, onDestination, type NavCounts, type NavDestination, type NavExtras } from '../lib/navModel'
import { Link } from '../lib/router'
import { NavCount } from './NavCount'
import { useRainbow } from './Shell'

/**
 * The rail of a narrow window: its places along the bottom, where a thumb
 * reaches them. The settings open from the title row above. It is a card inset
 * from the edges like the rail, 48px high, which holds a glyph but not a glyph
 * over its word, so every place shows its glyph alone and keeps its word as its
 * name.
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
}: {
  extras: NavExtras
  counts: NavCounts
  pathname: string
}) {
  const { t } = useT()
  useRainbow()
  const slots = barDestinations(extras)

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
      </div>
    </nav>
  )
}
