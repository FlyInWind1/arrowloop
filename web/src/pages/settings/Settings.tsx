import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { componentText, settingsNavOrder } from '@glimstone/core'
import { useLayout } from '@glimstone/react/engines'
import { SettingsNav } from '@glimstone/react/SettingsNav'

import type { WindowSettings } from '../../lib/api'
import { at } from '../../lib/base'
import { useT } from '../../lib/i18n'
import { navigate } from '../../lib/router'
import { openingTile, type TileId } from '../../lib/routes'
import { Apps } from '../Apps'
import { Security } from '../Security'
import { GeneralPage } from './GeneralPage'
import { InfoPage } from './InfoPage'
import { InstancesTile } from './InstancesTile'
import { IntegrationsPage } from './IntegrationsPage'
import { LookPage, type LookProps } from './LookPage'
import { NotificationsPage } from './NotificationsPage'
import { PairingPage } from './PairingPage'
import { SafetyPage } from './SafetyPage'
import { jumpTarget, markHit, onJump, SettingsSearch, takeJump } from './SettingsSearch'
import { SyncPage } from './SyncPage'
import { GROUP_TITLE, groupTiles, rememberedTile, rememberTile, setTileOrder, useTileOrder, type Tile } from './tiles'
import { TargetsTile } from './TargetsTile'

export interface SettingsProps {
  /** The page that is open, or null for the list of pages. */
  tile: TileId | null
  tiles: Tile[]
  look: LookProps
  version: string
  window: WindowSettings | null
  onWindow: (next: WindowSettings) => void
  /** The Targets page, which its tile draws whole. */
  targets: ReactNode
  /** The Instances page, which its tile draws whole. */
  instances: ReactNode
  /** Stands before the list of pages in a narrow window. */
  head?: ReactNode
}

/** How long a search result waits for its tile's cards, which may still be reading the settings. */
const JUMP_PATIENCE_MS = 2000

/** Below this width the list and the page take turns, as SettingsNav does. */
const LIST_AND_PAGE = 576

/**
 * Settings as the list of its pages beside the open one, with every card of
 * that page one under the other. The column scrolls as one, the list staying
 * at its top, and the search waits above the cards until somebody scrolls up
 * for it. Where the column is too narrow for both, the list and the page take
 * turns, and a page leads back to the list.
 *
 * The column reaches up and down through the gutter and pads both ends by the
 * same amount, as the other pages do in App.tsx, so the list and the first
 * card start on the rail's top line and a page's actions rest on the window's
 * bottom edge exactly where theirs do. The list starts where every page's
 * content does, --space-12 from the rail, which is also the distance
 * GlimStone keeps between the list and the page.
 */
export function Settings(props: SettingsProps) {
  const { tile, tiles, head } = props
  const { t, lang } = useT()
  const content = useRef<HTMLDivElement>(null)
  const [layout] = useLayout()
  const tileOrder = useTileOrder()

  const groups = groupTiles(tiles).map(({ group, tiles: rows }) => ({
    title: t(GROUP_TITLE[group]),
    items: rows.map((x) => {
      const Icon = x.icon
      return { id: x.id, label: t(x.labelKey), glyph: <Icon />, href: at(`/settings/${x.id}`) }
    }),
  }))
  // With cards the tiles stand in the person's order, without them the list keeps the app's.
  const order = useMemo(
    () => (layout === 'flat' ? tiles.map((x) => x.id) : (settingsNavOrder([{ items: tiles }], tileOrder) as TileId[])),
    [layout, tiles, tileOrder],
  )

  // Settings opened without a page shows the list on a phone. Beside the
  // list there is room for a page, so the one open last takes its place
  // before anything is painted.
  useLayoutEffect(() => {
    if (tile !== null || (content.current?.clientWidth ?? 0) < LIST_AND_PAGE) return
    navigate(`/settings/${openingTile(order, rememberedTile())}`, { replace: true })
  }, [tile, order])

  // The side a new page's cards slide in from: 1 for one further down the
  // list, -1 for one above, 0 on arrival.
  const previous = useRef<TileId | null>(null)
  const toward =
    previous.current === null || tile === null || previous.current === tile
      ? 0
      : order.indexOf(tile) > order.indexOf(previous.current)
        ? 1
        : -1
  useEffect(() => {
    previous.current = tile
    if (tile) rememberTile(tile)
    if (content.current) content.current.scrollTop = 0
  }, [tile])

  const [jumps, setJumps] = useState(0)
  useEffect(() => onJump(() => setJumps((n) => n + 1)), [])

  useEffect(() => {
    const jump = takeJump()
    if (!jump) return
    const started = performance.now()
    let frame = 0
    const look = () => {
      const el = content.current && jumpTarget(content.current, jump)
      const late = performance.now() - started >= JUMP_PATIENCE_MS
      // A page that is still reading its settings shows a card of the same
      // name without the row, so the card alone is taken only at the end.
      const found = el && (!jump.row || el.dataset.glimLabel === jump.row || late)
      if (found) {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' })
        markHit(el)
      } else if (!late) {
        frame = requestAnimationFrame(look)
      }
    }
    frame = requestAnimationFrame(look)
    return () => cancelAnimationFrame(frame)
  }, [tile, jumps])

  return (

    <div
      ref={content}
      data-settings-content
      className="-mt-[var(--page-gutter)] flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto pt-[var(--page-gutter)] sm:-mb-[var(--page-gutter)] sm:ps-[calc(var(--space-12)-var(--page-gutter))] sm:pe-6 md:pe-8"
    >
      {/* The width LIST_AND_PAGE stands for, where the list is there beside a page too. */}
      {head && <div className={`pb-6 ${tile === null ? '' : 'hidden min-[600px]:block'}`}>{head}</div>}
      <SettingsNav
        data-new="settings-tiles"
        groups={groups}
        value={tile}
        label={t('nav.settings')}
        backHref={at('/settings')}
        order={tileOrder}
        onReorder={setTileOrder}
        text={componentText(lang).settingsNav}
        onChange={(next) => navigate(next ? `/settings/${next}` : '/settings')}
        className="grow pb-4 sm:pb-[var(--page-gutter)]"
      >
        <SettingsSearch tiles={tiles} tile={tile} />
        {tile && (
          <div
            key={tile}
            className={`glim-page-enter flex w-full flex-col gap-8${toward ? ' glim-tab-slide' : ''}`}
            style={{ '--tab-dir': toward } as CSSProperties}
          >
            <TilePage {...props} tile={tile} />
          </div>
        )}
      </SettingsNav>
    </div>
  )
}

function TilePage({ tile, tiles, look, version, window, onWindow, targets, instances }: SettingsProps & { tile: TileId }) {
  switch (tile) {
    case 'general':
      return <GeneralPage window={window} onWindow={onWindow} />
    case 'look':
      return <LookPage {...look} pairing={tiles.some((x) => x.id === 'pairing')} pages={tiles} />
    case 'sync':
      return <SyncPage />
    case 'safety':
      return <SafetyPage />
    case 'notifications':
      return <NotificationsPage />
    case 'targets':
      return <TargetsTile page={targets} shares={tiles.some((x) => x.id === 'pairing')} />
    case 'instances':
      return <InstancesTile page={instances} />
    case 'integrations':
      return <IntegrationsPage />
    case 'security':
      return <Security />
    case 'pairing':
      return <PairingPage />
    case 'apps':
      return <Apps version={version} desktop={window !== null} />
    case 'info':
      return <InfoPage version={version} window={window} onWindow={onWindow} />
  }
}
