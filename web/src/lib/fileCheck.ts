// What the engine says about the monthly check of a job's files, shared by the
// browser and the phone; see internal/daemon/checks.go.

import type { TranslationKey } from './i18n.data'

/** A finished check. `unread` counts the files that went by size and time only. */
export type LastCheck = { began: string; finished: string; compared: number; unread: number; found: number }

/** A check that has begun. `running` is false while it waits to go on. */
export type GoingCheck = { began: string; running: boolean; done: number; total: number }

export type FileCheck = { last?: LastCheck; going?: GoingCheck }

/** One file a check found, with the side it is about where only one is. */
export type DamagedFile = { code: string; path: string; side?: string }

export type FileCheckReport = FileCheck & { findings: DamagedFile[] }

/** What is wrong with a file, naming the side by its place. */
export function damagedSaid(
  f: DamagedFile,
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string,
  places: [string, string],
): string {
  const place = places[f.side === 'right' ? 1 : 0]
  switch (f.code) {
    case 'contentChanged':
      return t('damaged.contentChanged', { place })
    case 'unreadable':
      return t('damaged.unreadable', { place })
    default:
      return t('damaged.agreedButDiffer')
  }
}
