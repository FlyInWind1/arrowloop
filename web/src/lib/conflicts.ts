// Shaped by what the helpers read rather than by the API types, so the phone,
// whose api.ts declares its own, can share them.

import type { Translate } from './i18n.data'

type Named = { job: string; copy: string }
type Dated = Named & { plain: string; at: string; left: { mod: string }; right: { mod: string } }
type Choice<C extends Dated, K> = { copy: string; keep: K; left: C['left']; right: C['right'] }
type Listing<C> = { conflicts: C[]; unread: { job: string; error: string }[] }

/** What becomes of the version somebody does not keep. */
export function otherVersionText(t: Translate, noTrash = false): string {
  return noTrash ? `${t('edit.part.deleted')}: ${t('edit.part.forGood')}` : t('conflict.otherToTrash')
}

/** Names one conflict across jobs, since two jobs can set aside the same path. */
export function conflictKey(c: Named): string {
  return `${c.job}\n${c.copy}`
}

/** The side holding the newer version, or null when both carry the same time. */
export function newerSide(c: Dated): 'left' | 'right' | null {
  const left = Date.parse(c.left.mod)
  const right = Date.parse(c.right.mod)
  if (left === right) return null
  return left > right ? 'left' : 'right'
}

/**
 * Groups one choice for many conflicts into one request per job, since a job
 * decides its own conflicts in a single run. Each choice carries the versions
 * it was made on, so the engine can tell when a file has changed since.
 */
export function decisionsByJob<C extends Dated, K extends string>(chosen: C[], keep: K): Map<string, Choice<C, K>[]> {
  const out = new Map<string, Choice<C, K>[]>()
  for (const c of chosen) {
    const list = out.get(c.job) ?? []
    list.push({ copy: c.copy, keep, left: c.left, right: c.right })
    out.set(c.job, list)
  }
  return out
}

/** Oldest first, then by job and path, the order the engine answers in. */
function inOrder(a: Dated, b: Dated): number {
  return Date.parse(a.at) - Date.parse(b.at) || a.job.localeCompare(b.job) || a.plain.localeCompare(b.plain)
}

/**
 * Puts a fresh answer for one job, or for all of them when job is empty, into
 * the listing the page holds, oldest conflict first as the engine sends them.
 */
export function mergeConflicts<C extends Dated>(held: Listing<C> | null, job: string, fresh: Listing<C>): Listing<C> {
  if (!job || !held) return fresh
  return {
    conflicts: [...held.conflicts.filter((c) => c.job !== job), ...fresh.conflicts].sort(inOrder),
    unread: [...held.unread.filter((u) => u.job !== job), ...fresh.unread],
  }
}

/** Drops selections whose conflict has left the list. */
export function stillListed(selected: Set<string>, listed: Named[]): Set<string> {
  const live = new Set(listed.map(conflictKey))
  const out = new Set([...selected].filter((k) => live.has(k)))
  return out.size === selected.size ? selected : out
}

/**
 * The kinds of conflict the tiles over the list count, in their fixed order:
 * the engine's two reasons for one and other, which takes a conflict without a
 * known reason, such as one an older build set aside.
 */
export const CONFLICT_KINDS = [
  { kind: 'changedBoth', label: 'conflicts.kind.changedBoth' },
  { kind: 'appearedDiffer', label: 'conflicts.kind.appearedDiffer' },
  { kind: 'other', label: 'conflicts.kind.other' },
] as const

export type ConflictKind = (typeof CONFLICT_KINDS)[number]['kind']

export function conflictKind(c: { why?: string }): ConflictKind {
  return c.why === 'changedBoth' || c.why === 'appearedDiffer' ? c.why : 'other'
}
