import type { ConnectionAction } from '@glimstone/react/ConnectionRow'
import { Notice } from '@glimstone/react/Notice'
import { useState } from 'react'

import { ConfirmWindow } from '../../../components/ConfirmWindow'
import { IconClose, IconConfirm, IconKeyRevoke } from '../../../components/glyphs'
import { api, type ConnectInfo, type GroupMember } from '../../../lib/api'
import { Badge, type BadgeTone } from '../../../lib/glimstone/Badge'
import { Card } from '../../../lib/glimstone/Card'
import { SubCard } from '../../../lib/glimstone/SubCard'
import { useT, type TranslationKey } from '../../../lib/i18n'
import { kindName, memberNote, refusalText, ROUTE_BADGE, seenAgo, type PairStage } from '../../../lib/pairing'
import { useToast } from '../../../lib/toast'
import { Instance, Mark, Rows, WaitRow } from './parts'

/** The badge each stage shows on this instance's row once there is a group. */
const STAGE_BADGE: Record<Exclude<PairStage, 'unpaired' | 'paired'>, { tone: BadgeTone; key: TranslationKey }> = {
  new: { tone: 'active', key: 'pairing.stateNew' },
  searching: { tone: 'neutral', key: 'pairing.stateSearching' },
  gone: { tone: 'neutral', key: 'pairing.stateSearching' },
  alone: { tone: 'warn', key: 'pairing.stateAlone' },
}

/** Paired is a state and nothing to press, so it is a dot and a word. */
function Approved({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-subline text-stone-textSub">
      <i aria-hidden="true" className="h-[7px] w-[7px] flex-none rounded-full bg-statusOkSolid" />
      {label}
    </span>
  )
}

/**
 * Who is in the group: the instances that wait for approval, those that did
 * not follow into the fortress, this instance with where it stands, the others
 * that are there and the approved ones that are away, each with the button
 * that takes it out.
 */
export function GroupCard({ group, stage, joinedAgo, hueIndex, onRefresh }: {
  group: ConnectInfo
  stage: PairStage
  joinedAgo: number
  hueIndex: number
  onRefresh: () => void
}) {
  const { t, lang } = useT()
  const push = useToast()
  const [busy, setBusy] = useState(false)
  const [asked, setAsked] = useState<{ kind: 'refuse' | 'remove'; id: string; name: string } | null>(null)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
      onRefresh()
    } catch (e) {
      push(refusalText(t, e), 'fail')
    } finally {
      setBusy(false)
    }
  }

  const shownName = (n: string) => n || t('pairing.thisInstance')
  const remove = (id: string, name: string): ConnectionAction => ({
    id: 'remove',
    label: t('pairing.remove'),
    labelKey: 'pairing.remove',
    glyph: <IconKeyRevoke />,
    disabled: busy,
    onClick: () => setAsked({ kind: 'remove', id, name }),
  })
  const kindBadge = (deployment: string | undefined) => {
    const word = kindName(t, deployment ?? '')
    return word ? <Badge>{word}</Badge> : undefined
  }
  const memberBadges = (m: GroupMember) => {
    const route = m.approved && m.route ? ROUTE_BADGE[m.route] : null
    const kind = kindBadge(m.deployment)
    if (!route) return kind
    return (
      <>
        <Badge tone={route.tone}>{t(route.key)}</Badge>
        {kind}
      </>
    )
  }
  const badge = stage !== 'unpaired' && stage !== 'paired' ? STAGE_BADGE[stage] : null

  return (
    <Card title={t('nav.instances')} hint={t('pairing.groupHint')} hueIndex={hueIndex}>
      <div className="flex min-w-0 flex-col gap-4" data-stage={stage}>
        {group.awaiting && (
          <div role="status">
            <Notice tone="warn">{t('pairing.awaiting')}</Notice>
          </div>
        )}

        {group.pending.length > 0 && (
          <SubCard title={t('pairing.pendingTitle')} hint={t('pairing.pendingTip')}>
            <Rows>
              {group.pending.map((p) => (
                <Instance
                  key={p.id}
                  name={shownName(p.name)}
                  badges={kindBadge(group.members.find((m) => m.id === p.id)?.deployment)}
                  note={t('pairing.fingerprint', { fingerprint: p.fingerprint })}
                  actions={[
                    {
                      id: 'refuse',
                      label: t('pairing.refuse'),
                      labelKey: 'pairing.refuse',
                      glyph: <IconClose />,
                      disabled: busy,
                      onClick: () => setAsked({ kind: 'refuse', id: p.id, name: shownName(p.name) }),
                    },
                    {
                      id: 'approve',
                      label: t('pairing.approve'),
                      labelKey: 'pairing.approve',
                      glyph: <IconConfirm />,
                      disabled: busy,
                      onClick: () => void run(() => api.approveMember(p.id)),
                    },
                  ]}
                />
              ))}
            </Rows>
          </SubCard>
        )}

        {group.behind.length > 0 && (
          <SubCard title={t('pairing.behindTitle')} hint={t('pairing.behindTip')}>
            <Rows>
              {group.behind.map((m) => (
                <Instance key={m.id} name={m.name || m.id} badges={kindBadge(m.deployment)} actions={[remove(m.id, m.name)]} />
              ))}
            </Rows>
          </SubCard>
        )}

        <div className="flex min-w-0 flex-col gap-3">
          <Rows>
            <Instance
              name={shownName(group.name)}
              badges={kindBadge(group.deployment)}
              state={
                <>
                  <Mark>{t('pairing.thisInstance')}</Mark>
                  {stage === 'paired' && <Approved label={t('pairing.paired')} />}
                  {badge && (
                    <span data-testid="pair-state" className="flex">
                      <Badge tone={badge.tone}>{t(badge.key)}</Badge>
                    </span>
                  )}
                </>
              }
            />
            {group.members.map((m) => (
              <Instance
                key={m.id}
                name={m.name || m.id}
                badges={memberBadges(m)}
                state={
                  m.approved ? (
                    <Approved label={t('pairing.approved')} />
                  ) : (
                    <Badge tone="warn">{t(m.reached ? 'pairing.pendingTitle' : 'pairing.notReached')}</Badge>
                  )
                }
                note={memberNote(t, m)}
                actions={[remove(m.id, m.name)]}
              />
            ))}
            {group.away.map((m) => (
              <Instance
                key={m.id}
                name={m.name || m.id}
                badges={kindBadge(m.deployment)}
                state={<Badge tone="neutral">{t('pairing.notReachable')}</Badge>}
                note={m.lastSeen > 0 ? t('pairing.lastSeen', { time: seenAgo(lang, m.lastSeen) }) : undefined}
                actions={[remove(m.id, m.name)]}
              />
            ))}
          </Rows>
          {stage === 'new' ? (
            <WaitRow text={t('pairing.waitNext')} />
          ) : stage !== 'paired' && stage !== 'unpaired' ? (
            <WaitRow text={t('pairing.searching')} seconds={stage === 'searching' ? joinedAgo : undefined} />
          ) : null}
        </div>
      </div>

      {asked && (
        <ConfirmWindow
          title={asked.kind === 'refuse' ? t('pairing.refuseTitle', { name: asked.name }) : t('pairing.removeTitle', { name: asked.name })}
          message={asked.kind === 'refuse' ? t('pairing.refuseConfirm', { name: asked.name }) : t('pairing.removeConfirm', { name: asked.name })}
          confirmLabel={asked.kind === 'refuse' ? t('pairing.refuse') : t('pairing.remove')}
          confirmLabelKey={asked.kind === 'refuse' ? 'pairing.refuse' : 'pairing.remove'}
          cancelLabel={t('confirm.cancel')}
          onCancel={() => setAsked(null)}
          onConfirm={() => {
            const { kind, id } = asked
            setAsked(null)
            void run(() => (kind === 'refuse' ? api.refuseMember(id) : api.removeMember(id)))
          }}
        />
      )}
    </Card>
  )
}
