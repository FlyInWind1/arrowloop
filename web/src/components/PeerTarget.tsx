import { useEffect, useState } from 'react'

import { api, type Shared } from '../lib/api'
import { Button } from '../lib/glimstone/Button'
import { useT } from '../lib/i18n'
import type { TranslationKey } from '../lib/i18n.data'
import { optionLabel } from '../lib/optionNames'
import { pairedDevices, shareChoice, unlisted, type PairedDevice } from '../lib/shares'
import { navigate } from '../lib/router'
import { Choice, FieldRow } from './Field'
import { IconLink, IconRetry } from './glyphs'
import { Empty } from './Shell'

/** The backend of a paired-device target (internal/peerfs). */
export const PEER = 'arrowloop-peer'

/** The folders of one device, or why there are none to show. */
type Listing = { member: string; shares: Shared[] | null; failed?: TranslationKey }

/**
 * The settings of a paired-device target: one of the devices of the group and
 * one of the folders it shares. A device or folder saved before stays on offer
 * under its id while the group does not list it.
 */
export function PeerPick({
  values,
  onChange,
}: {
  values: Record<string, string>
  onChange: (next: { member: string; share: string }) => void
}) {
  const { t } = useT()
  const member = values.member ?? ''
  const share = values.share ?? ''
  const [devices, setDevices] = useState<PairedDevice[] | null>(null)
  const [listing, setListing] = useState<Listing | null>(null)
  const [asked, setAsked] = useState(0)

  useEffect(() => {
    api.connect().then(
      (group) => setDevices(pairedDevices(group)),
      () => setDevices([]),
    )
  }, [])

  useEffect(() => {
    if (!member) return
    let current = true
    api.instanceShares(member).then(
      (shares) => current && setListing({ member, shares }),
      (e) => current && setListing({ member, shares: null, failed: unlisted(e) }),
    )
    return () => {
      current = false
    }
  }, [member, asked])

  if (devices === null) return null
  const pairing = t('settings.pairing')
  if (devices.length === 0 && !member) {
    return (
      <div>
        <Empty art="instances">{t('targets.peer.noDevices')}</Empty>
        <div className="glim-empty-foot">
          <Button label={pairing} labelKey="settings.pairing" glyph={<IconLink />} tone="accent" onClick={() => navigate('/settings/pairing')} />
        </div>
      </div>
    )
  }

  const deviceOptions = [
    { value: '', label: t('targets.peer.pickDevice') },
    ...devices.map((d) => ({ value: d.id, label: d.away ? t('targets.peer.away', { name: d.name }) : d.name })),
  ]
  if (member && !devices.some((d) => d.id === member)) deviceOptions.push({ value: member, label: member })

  const shown = listing?.member === member ? listing : null
  const shares = shown?.shares ?? []
  // A folder saved before keeps its selector, which still names it.
  const bare = shown?.shares?.length === 0 && !share
  const shareOptions = [
    { value: '', label: t('targets.peer.pickShare') },
    ...shares.map((s) => ({ value: s.id, label: shareChoice(s, t) })),
  ]
  if (share && !shares.some((s) => s.id === share)) shareOptions.push({ value: share, label: share })

  return (
    <>
      <FieldRow label={optionLabel('member', t, PEER)} hint={bare ? t('targets.peer.noShares', { targets: t('nav.targets') }) : undefined}>
        <Choice
          value={member}
          onChange={(next) => onChange({ member: next, share: '' })}
          label={optionLabel('member', t, PEER)}
          options={deviceOptions}
        />
      </FieldRow>
      {member && !bare && (
        <FieldRow label={t('targets.peer.share')} hint={t('targets.peer.shareHint')}>
          <Choice
            value={share}
            onChange={(next) => onChange({ member, share: next })}
            label={t('targets.peer.share')}
            options={shareOptions}
          />
        </FieldRow>
      )}
      {shown?.failed && <p className="text-subline text-stone-textSub">{t(shown.failed)}</p>}
      {bare && (
        <div>
          <Empty art="shares">{t('targets.peer.sharesNone')}</Empty>
          <div className="glim-empty-foot">
            <Button label={t('relay.checkAgain')} labelKey="relay.checkAgain" glyph={<IconRetry />} onClick={() => setAsked((n) => n + 1)} />
          </div>
        </div>
      )}
    </>
  )
}
