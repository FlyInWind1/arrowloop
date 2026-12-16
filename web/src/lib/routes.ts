// Every address the interface answers, and where a retired one leads instead.

import type { NavPins } from './navPins'

/** The settings pages in their list's order, Info last. */
export const TILE_IDS = ['general', 'look', 'notifications', 'sync', 'safety', 'targets', 'instances', 'integrations', 'security', 'pairing', 'apps', 'info'] as const

export type TileId = (typeof TILE_IDS)[number]

/** Tiles that were renamed or merged, so a bookmark to the old address still lands. */
export const FORMER_TILES: Record<string, TileId> = {
  engine: 'sync',
  workload: 'general',
  exclude: 'sync',
  anomalies: 'safety',
  app: 'apps',
}

export type View =
  | { page: 'dashboard' | 'jobs' | 'conflicts' | 'trash' | 'history' | 'welcome' | 'anomalies' | 'targets' | 'instances' }
  | { page: 'job'; name: string }
  | { page: 'remoteJob'; instance: string; name: string }
  | { page: 'settings'; tile: TileId | null }

/** `wait` holds an address back until the engine has said what it leads to. */
export type Resolved = { view: View } | { redirect: string } | { wait: true }

export interface RouteContext {
  pins: NavPins
  /** Whether the anomaly notes are switched on; null until the settings are read. */
  anomalies: boolean | null
  /** The tiles this build offers, in order. */
  tiles: readonly TileId[]
  /** Whether this is the first start, with no job yet; null until the jobs are read. */
  fresh?: boolean | null
}

/** A part of the address as typed when it is no valid escape, so it names no job rather than breaking the page. */
function decode(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

/** Where the app opens and where an address that leads nowhere lands: the Overview while it is pinned, else Jobs. */
export function home(pins: NavPins): string {
  return pins.dashboard ? '/dashboard' : '/jobs'
}

export function resolveRoute(pathname: string, search: URLSearchParams, ctx: RouteContext): Resolved {
  const query = search.toString() ? `?${search}` : ''
  const parts = pathname.split('/').filter(Boolean).map(decode)
  const [first, second, third, fourth] = parts

  switch (first) {
    case undefined:
      if (ctx.fresh === null) return { wait: true }
      return { redirect: ctx.fresh ? '/welcome' : home(ctx.pins) }
    case 'dashboard':
      if (!ctx.pins.dashboard) return { redirect: '/jobs' }
      return parts.length === 1 ? { view: { page: 'dashboard' } } : { redirect: '/dashboard' }
    case 'welcome':
      return parts.length === 1 ? { view: { page: 'welcome' } } : { redirect: '/welcome' }
    case 'jobs':
      if (parts.length === 1) return { view: { page: 'jobs' } }
      if (parts.length === 2 && second) return { view: { page: 'job', name: second } }
      // The preview is a card on the job's page.
      if (parts.length === 3 && second && third === 'preview') return { redirect: `/jobs/${encodeURIComponent(second)}` }
      return { redirect: '/jobs' }
    case 'conflicts':
    case 'trash':
    case 'history':
      return parts.length === 1 ? { view: { page: first } } : { redirect: `/${first}${query}` }
    case 'settings':
      return settings(second, parts.length, query, ctx)
    case 'anomalies':
      if (ctx.anomalies === null) return { wait: true }
      if (!ctx.anomalies) return { redirect: '/jobs' }
      return parts.length === 1 ? { view: { page: 'anomalies' } } : { redirect: `/anomalies${query}` }
    case 'targets':
      // An unpinned page lives on its tile, so its own address leads there.
      if (parts.length > 1) return { redirect: '/targets' }
      return ctx.pins.targets ? { view: { page: 'targets' } } : { redirect: `/settings/targets${query}` }
    case 'instances':
      // A job of another instance opens from the Overview as well, so its page
      // does not wait for Instances to be pinned.
      if (parts.length === 4 && second && third === 'jobs' && fourth) return { view: { page: 'remoteJob', instance: second, name: fourth } }
      if (parts.length > 1) return { redirect: '/instances' }
      return ctx.pins.instances ? { view: { page: 'instances' } } : { redirect: `/settings/instances${query}` }
  }
  return { redirect: home(ctx.pins) }
}

/**
 * The page Settings opens on where there is room for the list beside it: the
 * one that was open last, where a renamed one went, or the first.
 */
export function openingTile(tiles: readonly TileId[], remembered: string | null): TileId {
  const at = remembered && (FORMER_TILES[remembered] ?? remembered)
  return tiles.find((id) => id === at) ?? tiles[0] ?? 'general'
}

// Settings without a page is the phone's list of pages. A window with room
// for the list beside a page opens the remembered one instead, which only the
// list can tell, since it answers to its own width.
function settings(tile: string | undefined, depth: number, query: string, ctx: RouteContext): Resolved {
  const offered = (id: string | null | undefined): id is TileId => !!id && (ctx.tiles as readonly string[]).includes(id)
  const first = ctx.tiles[0] ?? 'general'
  if (tile === undefined) return { view: { page: 'settings', tile: null } }
  if (depth === 2 && offered(tile)) return { view: { page: 'settings', tile } }
  const moved = FORMER_TILES[tile]
  if (moved && offered(moved)) return { redirect: `/settings/${moved}${query}` }
  return { redirect: `/settings/${first}` }
}

/** The address of a job of another instance of the group. */
export function remoteJobPath(instance: string, job: string): string {
  return `/instances/${encodeURIComponent(instance)}/jobs/${encodeURIComponent(job)}`
}

/** The address of a page another screen narrows to one job, and on Anomalies to one finding. */
export function jobPlace(page: 'jobs' | 'conflicts' | 'trash' | 'anomalies', job: string, finding?: string): string {
  const query = [job && `job=${encodeURIComponent(job)}`, finding && `finding=${encodeURIComponent(finding)}`].filter(Boolean)
  return query.length ? `/${page}?${query.join('&')}` : `/${page}`
}
