// Where an instance stands in its group and how a refusal reads, kept apart
// from the cards so the rules can be tested without drawing them.

import { ApiError, type ConnectInfo, type Deployment, type GroupMember, type MemberRoute } from './api'
import type { BadgeTone } from './badge'
import type { Translate, TranslationKey } from './i18n.data'
import { since } from './since'

/** How long a new member may take to show up before the card suggests why
 *  nobody has. The relay puts a member through within seconds. */
export const ALONE_AFTER_S = 60

/** "gone" is a group whose members were there once and are unreachable now. */
export type PairStage = 'unpaired' | 'new' | 'searching' | 'alone' | 'gone' | 'paired'

/**
 * The stage, read from the group, the seconds since this instance entered it
 * and whether this page made its phrase.
 */
export function pairStage(g: Pick<ConnectInfo, 'active' | 'members' | 'memberSeen'>, joinedAgo: number, createdHere: boolean): PairStage {
  if (!g.active) return 'unpaired'
  if (g.members.length > 0) return 'paired'
  if (g.memberSeen) return 'gone'
  if (joinedAgo >= ALONE_AFTER_S) return 'alone'
  return createdHere ? 'new' : 'searching'
}

/** Whether the group holds another instance, here now or away for a while. */
export function hasPartners(g: Pick<ConnectInfo, 'members' | 'away'>): boolean {
  return g.members.length > 0 || g.away.length > 0
}

export const KIND: Record<Deployment, TranslationKey> = {
  container: 'instances.kind.container',
  server: 'instances.kind.server',
  desktop: 'instances.kind.desktop',
  phone: 'instances.kind.phone',
  android: 'instances.kind.phone',
}

/** The kind an instance announced, in the reader's words, or nothing for one it did not. */
export function kindName(t: Translate, deployment: string): string {
  return deployment in KIND ? t(KIND[deployment as Deployment]) : ''
}

/**
 * The badge for the way a member's files take. Each way has a colour of its
 * own: green for the shortest, the accent for the overlay network and amber
 * for the relay, which still works but is the slowest and passes a third machine.
 */
export const ROUTE_BADGE: Record<MemberRoute, { tone: BadgeTone; key: TranslationKey }> = {
  lan: { tone: 'ok', key: 'pairing.routeLan' },
  yggdrasil: { tone: 'active', key: 'pairing.routeYggdrasil' },
  relay: { tone: 'warn', key: 'pairing.routeRelay' },
}

/** The line under a member that the relay lists but that has not called yet. */
export function memberNote(t: Translate, m: GroupMember): string | undefined {
  return m.approved || m.reached ? undefined : t('pairing.notReachedNote')
}

/** A refused phrase or pairing request in the reader's language. */
export function refusalText(t: Translate, e: unknown): string {
  if (e instanceof ApiError) {
    const v = e.values ?? {}
    switch (e.code) {
      case 'word_count':
        return t('pairing.errWordCount', { count: v.count ?? '' })
      case 'unknown_word':
        return t('pairing.errUnknownWord', { position: v.position ?? '', word: v.word ?? '' })
      case 'checksum':
        return t('pairing.errChecksum')
      case 'phraseExists':
        return t('pairing.errExists')
      case 'signInAgain':
        return t('signin.error.signInAgain')
    }
    if (e.status === 403) return t('login.wrong')
    if (e.status === 429) return t('login.locked')
  }
  return e instanceof Error ? e.message : String(e)
}

/** When something was last seen, from Unix seconds, as "5 minutes ago". */
export function seenAgo(lang: string, unixSeconds: number, now = Date.now()): string {
  const { count, unit } = since(new Date(unixSeconds * 1000).toISOString(), now)
  return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-count, unit)
}
