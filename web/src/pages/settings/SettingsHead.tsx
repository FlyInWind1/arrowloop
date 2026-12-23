import type { CSSProperties } from 'react'

import { NavCount } from '../../components/NavCount'
import { hueVars } from '../../lib/appearance'
import { useT } from '../../lib/i18n'
import { settingsHead, type NavCounts, type NavExtras } from '../../lib/navModel'
import { Link } from '../../lib/router'

/**
 * The findings and the trash before the settings' own pages in a narrow
 * window, side by side with what waits in each at the corner.
 */
export function SettingsHead({ extras, counts }: { extras: NavExtras; counts: NavCounts }) {
  const { t } = useT()
  return (
    <div className="flex gap-2">
      {settingsHead(extras).map((d, i) => {
        const Icon = d.icon
        const label = t(d.labelKey)
        const count = d.count ? counts[d.count] : 0
        return (
          <Link
            key={d.to}
            to={d.to}
            aria-label={count ? `${label}, ${count}` : undefined}
            className="glim-card glim-hue relative flex min-h-24 min-w-0 flex-1 flex-col items-center justify-center gap-2 p-3 text-center text-body font-medium text-stone-textSub hover:bg-hover [&_svg]:h-6 [&_svg]:w-6"
            style={hueVars(i) as CSSProperties}
          >
            <Icon />
            <span className="max-w-full [overflow-wrap:anywhere]">{label}</span>
            {count > 0 && <NavCount value={count} className="absolute end-2 top-2" />}
          </Link>
        )
      })}
    </div>
  )
}
