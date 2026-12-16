// The one ordered list of the app's places. The sidebar, the bar a narrow
// window shows instead and the places behind its More are filters of it, so no two
// of them can name, order or draw a place differently.
//
// The list holds no colour: a rainbow position is an entry's rank among the
// entries a surface shows, so each surface counts as it renders.

import type { ComponentType } from 'react'

import {
  IconAnomalies,
  IconConflict,
  IconDashboard,
  IconGear,
  IconHistory,
  IconServer,
  IconSync,
  IconTabStorage,
  IconTrash,
} from '../components/glyphs'
import type { TranslationKey } from './i18n.data'

/** What an entry counts beside its name. */
export type NavCountKind = 'running' | 'conflicts' | 'trash' | 'findings'

export type NavCounts = Record<NavCountKind, number>

export interface NavDestination {
  to: string
  labelKey: TranslationKey
  icon: ComponentType
  count?: NavCountKind
  sidebar: boolean
  /** Stands at the foot of the sidebar, below sign out. */
  footer: boolean
  /** A slot of the bottom bar; every other entry waits behind More. */
  bar: boolean
  /** Listed where the window is narrow, on the bar or behind More. */
  phone: boolean
}

/**
 * The places that are not always in the rail: the Overview, Targets and
 * Instances while pinned, Anomalies while switched on.
 */
export type NavExtras = { dashboard: boolean; targets: boolean; instances: boolean; anomalies: boolean }

/**
 * The whole navigation in sidebar order. A pin flips a flag and never removes
 * an entry, so the order between any two entries is the same everywhere.
 * Anomalies stands beside Conflicts, since both list what waits for an answer.
 *
 * The bar holds four places. The Overview takes the first one while it is
 * pinned and Settings moves behind More for it, as on the phone app.
 */
export function destinations(extras: NavExtras): NavDestination[] {
  return [
    {
      to: '/dashboard',
      labelKey: 'nav.overview',
      icon: IconDashboard,
      sidebar: extras.dashboard,
      footer: false,
      bar: extras.dashboard,
      phone: extras.dashboard,
    },
    { to: '/jobs', labelKey: 'nav.jobs', icon: IconSync, count: 'running', sidebar: true, footer: false, bar: true, phone: true },
    {
      to: '/conflicts',
      labelKey: 'nav.conflicts',
      icon: IconConflict,
      count: 'conflicts',
      sidebar: true,
      footer: false,
      bar: true,
      phone: true,
    },
    ...(extras.anomalies
      ? [
          {
            to: '/anomalies',
            labelKey: 'nav.anomalies',
            icon: IconAnomalies,
            count: 'findings',
            sidebar: true,
            footer: false,
            bar: false,
            phone: true,
          } as const,
        ]
      : []),
    { to: '/trash', labelKey: 'nav.trash', icon: IconTrash, count: 'trash', sidebar: true, footer: false, bar: false, phone: true },
    { to: '/history', labelKey: 'nav.history', icon: IconHistory, sidebar: true, footer: false, bar: true, phone: true },
    // Targets is behind More pinned or not, so More never opens on
    // nothing.
    { to: '/targets', labelKey: 'nav.targets', icon: IconTabStorage, sidebar: extras.targets, footer: false, bar: false, phone: true },
    {
      to: '/instances',
      labelKey: 'nav.instances',
      icon: IconServer,
      sidebar: extras.instances,
      footer: false,
      bar: false,
      phone: extras.instances,
    },
    { to: '/settings', labelKey: 'nav.settings', icon: IconGear, sidebar: true, footer: true, bar: !extras.dashboard, phone: true },
  ]
}

export function sidebarDestinations(extras: NavExtras): NavDestination[] {
  return destinations(extras).filter((d) => d.sidebar)
}

export function barDestinations(extras: NavExtras): NavDestination[] {
  return destinations(extras).filter((d) => d.phone && d.bar)
}

/** Behind More waits every page without a slot that a narrow window shows. */
export function moreDestinations(extras: NavExtras): NavDestination[] {
  return destinations(extras).filter((d) => d.phone && !d.bar)
}

/** Whether a path is the destination or a page below it. */
export function onDestination(pathname: string, d: NavDestination): boolean {
  return pathname === d.to || pathname.startsWith(`${d.to}/`)
}
