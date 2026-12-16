import { useMemo, useSyncExternalStore, type ComponentType } from 'react'

import {
  IconInfo,
  IconLink,
  IconNotifications,
  IconPlug,
  IconServer,
  IconShieldOn,
  IconSync,
  IconTabApp,
  IconTabGeneral,
  IconTabLook,
  IconTabSecurity,
  IconTabStorage,
} from '../../components/glyphs'
import type { TranslationKey } from '../../lib/i18n'
import { TILE_IDS, type TileId } from '../../lib/routes'

/** The group a page stands in, under its title in the settings list. */
export type TileGroup = 'app' | 'sync' | 'access' | 'about'

export interface Tile {
  id: TileId
  labelKey: TranslationKey
  icon: ComponentType
  group: TileGroup
}

const TILES: Record<TileId, Tile> = {
  general: { id: 'general', labelKey: 'settings.general', icon: IconTabGeneral, group: 'app' },
  look: { id: 'look', labelKey: 'settings.look', icon: IconTabLook, group: 'app' },
  notifications: { id: 'notifications', labelKey: 'settings.notifications', icon: IconNotifications, group: 'app' },
  sync: { id: 'sync', labelKey: 'settings.sync', icon: IconSync, group: 'sync' },
  safety: { id: 'safety', labelKey: 'settings.safetyNet', icon: IconShieldOn, group: 'sync' },
  targets: { id: 'targets', labelKey: 'nav.targets', icon: IconTabStorage, group: 'sync' },
  instances: { id: 'instances', labelKey: 'nav.instances', icon: IconServer, group: 'sync' },
  integrations: { id: 'integrations', labelKey: 'settings.integrations', icon: IconPlug, group: 'sync' },
  security: { id: 'security', labelKey: 'settings.security', icon: IconTabSecurity, group: 'access' },
  pairing: { id: 'pairing', labelKey: 'settings.pairing', icon: IconLink, group: 'access' },
  apps: { id: 'apps', labelKey: 'settings.apps', icon: IconTabApp, group: 'access' },
  info: { id: 'info', labelKey: 'settings.info', icon: IconInfo, group: 'about' },
}

export const GROUP_TITLE: Record<TileGroup, TranslationKey> = {
  app: 'settings.group.app',
  sync: 'settings.group.sync',
  access: 'settings.group.access',
  about: 'settings.group.about',
}

/** The pages in their groups, each group once, in the order the pages come. */
export function groupTiles(tiles: Tile[]): { group: TileGroup; tiles: Tile[] }[] {
  const groups: { group: TileGroup; tiles: Tile[] }[] = []
  for (const tile of tiles) {
    const last = groups.at(-1)
    if (last?.group === tile.group) last.tiles.push(tile)
    else groups.push({ group: tile.group, tiles: [tile] })
  }
  return groups
}

/**
 * The tiles this build offers. Security is left out where the interface cannot
 * keep a password of its own, the desktop window, Pairing and Instances where
 * the engine cannot be paired and Integrations where it has no built-in VPN;
 * each is null while nobody has asked yet, which keeps the tile so its address
 * does not bounce.
 */
export function settingsTiles(security: boolean | null, pairing: boolean | null = null, vpn: boolean | null = null): Tile[] {
  const offered: Partial<Record<TileId, boolean | null>> = { security, pairing, instances: pairing, integrations: vpn }
  return TILE_IDS.filter((id) => offered[id] !== false).map((id) => TILES[id])
}

/** A name the settings carried in an earlier version, and the tile that holds it. */
export interface FormerName {
  labelKey: TranslationKey
  tile: TileId
  /** The card that carries the thing under its new name, where it was a card. */
  card?: TranslationKey
}

/**
 * Old names stay findable in the search, listed first, since somebody who
 * learned the old app looks for the old word.
 */
export const FORMER_NAMES: FormerName[] = [
  { labelKey: 'settings.engine', tile: 'sync' },
  { labelKey: 'settings.app', tile: 'apps' },
  { labelKey: 'engine.work', tile: 'general' },
  { labelKey: 'engine.memory', tile: 'general' },
  { labelKey: 'engine.telling', tile: 'safety' },
  { labelKey: 'former.backup', tile: 'general', card: 'autoBackup.title' },
  { labelKey: 'former.sets', tile: 'sync', card: 'engine.sets' },
]

const REMEMBERED = 'arrowloop.settingsTile'

export function rememberedTile(): string | null {
  try {
    return localStorage.getItem(REMEMBERED)
  } catch {
    return null
  }
}

export function rememberTile(id: TileId) {
  try {
    localStorage.setItem(REMEMBERED, id)
  } catch {
    // Without storage Settings opens on its first tile, which is no loss.
  }
}

const ORDER = 'arrowloop.settingsOrder'

function readOrder(): string {
  try {
    return localStorage.getItem(ORDER) ?? ''
  } catch {
    return ''
  }
}

function parseOrder(raw: string): string[] {
  try {
    const stored: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []
  } catch {
    // A hand-edited value falls back to the app's own order.
    return []
  }
}

const orderListeners = new Set<() => void>()

function subscribeOrder(listener: () => void) {
  orderListeners.add(listener)
  // Another tab moving a tile moves it here too.
  window.addEventListener('storage', listener)
  return () => {
    orderListeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

/** The order the person dragged the tiles into, kept per browser; empty for the app's own. */
export function useTileOrder(): string[] {
  const raw = useSyncExternalStore(subscribeOrder, readOrder)
  return useMemo(() => parseOrder(raw), [raw])
}

/** Keeps an order, or with null goes back to the app's own. */
export function setTileOrder(ids: string[] | null) {
  try {
    if (ids) localStorage.setItem(ORDER, JSON.stringify(ids))
    else localStorage.removeItem(ORDER)
  } catch {
    // Without storage the tiles keep the app's order.
    return
  }
  for (const listener of orderListeners) listener()
}