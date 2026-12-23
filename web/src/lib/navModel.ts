// The one ordered list of the app's places. The sidebar, the bar a narrow
// window shows instead and the head of its settings are filters of it, so no
// two of them can name, order or draw a place differently.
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
  /** Where a narrow window lists it: on the bottom bar or at the head of the settings. */
  small?: 'bar' | 'settings'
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
 * In a narrow window the settings open from the title row, as on the phone app.
 */
export function destinations(extras: NavExtras): NavDestination[] {
  return [
    {
      to: '/dashboard',
      labelKey: 'nav.overview',
      icon: IconDashboard,
      sidebar: extras.dashboard,
      footer: false,
      small: extras.dashboard ? 'bar' : undefined,
    },
    { to: '/jobs', labelKey: 'nav.jobs', icon: IconSync, count: 'running', sidebar: true, footer: false, small: 'bar' },
    {
      to: '/conflicts',
      labelKey: 'nav.conflicts',
      icon: IconConflict,
      count: 'conflicts',
      sidebar: true,
      footer: false,
      small: 'bar',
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
            small: 'settings',
          } as const,
        ]
      : []),
    { to: '/trash', labelKey: 'nav.trash', icon: IconTrash, count: 'trash', sidebar: true, footer: false, small: 'settings' },
    { to: '/history', labelKey: 'nav.history', icon: IconHistory, sidebar: true, footer: false, small: 'bar' },
    { to: '/targets', labelKey: 'nav.targets', icon: IconTabStorage, sidebar: extras.targets, footer: false },
    { to: '/instances', labelKey: 'nav.instances', icon: IconServer, sidebar: extras.instances, footer: false },
    { to: '/settings', labelKey: 'nav.settings', icon: IconGear, sidebar: true, footer: true },
  ]
}

export function sidebarDestinations(extras: NavExtras): NavDestination[] {
  return destinations(extras).filter((d) => d.sidebar)
}

export function barDestinations(extras: NavExtras): NavDestination[] {
  return destinations(extras).filter((d) => d.small === 'bar')
}

/** The places the settings of a narrow window start with. */
export function settingsHead(extras: NavExtras): NavDestination[] {
  return destinations(extras).filter((d) => d.small === 'settings')
}

/** Whether a path is the destination or a page below it. */
export function onDestination(pathname: string, d: NavDestination): boolean {
  return pathname === d.to || pathname.startsWith(`${d.to}/`)
}
