import { Button } from '@glimstone/react/Button'
import { useEffect, useRef, useState } from 'react'

import { api, type RawJob } from '../lib/api'
import { Toggle } from '../lib/glimstone/Toggle'
import { useT } from '../lib/i18n'
import { withWifi } from '../lib/jobNetwork'
import { tunnelName, vpnChoiceNote, type VpnState } from '../lib/vpn'
import { AskButton } from './AskButton'
import { Choice, FieldRow, Text } from './Field'
import { PartGroup } from './JobParts'
import { Selector } from './Selector'

/** What this instance has to choose from: whether it is a phone, and its VPNs. */
type Offers = { phone: boolean; vpn: boolean; state?: VpnState }

/**
 * Which networks a job's runs use, for a job with a side across one, since
 * folders on this device never touch any. Mobile data, roaming and wifis are
 * asked for where the engine runs on a phone. A job that names a VPN where it
 * does nothing, or one that is gone, keeps the choice, so it can be set to none.
 */
export function JobNetwork({ job, across, patch }: { job: RawJob; across: boolean; patch: (next: Partial<RawJob>) => void }) {
  const { t } = useT()
  const [offers, setOffers] = useState<Offers | null>(null)
  useEffect(() => {
    api
      .capabilities()
      .then(async (c) => setOffers({ phone: !!c.device, vpn: !!c.vpn, state: c.vpn ? await api.vpn() : undefined }))
      .catch(() => setOffers(null))
  }, [])
  if (!offers) return null

  const through = typeof job.vpn === 'string' ? job.vpn : ''
  const tunnels = offers.state?.tunnels ?? []
  const limits = across && offers.phone
  const choosesVpn = through !== '' || (across && tunnels.length > 0)
  if (!limits && !choosesVpn) return null
  const note = vpnChoiceNote(offers.vpn, tunnels, through)

  return (
    <PartGroup title={t('edit.network')} data-new="job-network">
      {limits && (
        <>
          <FieldRow label={t('edit.mobileData')} hint={t('edit.mobileDataHint')}>
            <Toggle checked={!job.noMobile} onChange={(on) => patch({ noMobile: on ? undefined : true })} label={t('edit.mobileData')} hideLabel />
          </FieldRow>
          {!job.noMobile && (
            <FieldRow label={t('edit.roaming')}>
              <Toggle checked={!job.noRoaming} onChange={(on) => patch({ noRoaming: on ? undefined : true })} label={t('edit.roaming')} hideLabel />
            </FieldRow>
          )}
          <Wifis names={job.wifis ?? []} onChange={(wifis) => patch({ wifis })} />
        </>
      )}
      {choosesVpn && (
        <FieldRow label={t('edit.vpn')} hint={t('edit.vpnHint')} data-new="vpn">
          <Choice
            value={through}
            onChange={(vpn) => patch({ vpn: vpn || undefined })}
            options={[
              { value: '', label: t('edit.vpnOff') },
              ...tunnels.map((x) => ({ value: x.id, label: tunnelName(x, offers.state!.providers) })),
              // The id is all that is left of a VPN that is gone.
              ...(through && !tunnels.some((x) => x.id === through) ? [{ value: through, label: through }] : []),
            ]}
            label={t('edit.vpn')}
          />
          {note && (
            <p role="status" className="basis-full text-subline text-statusWarn">
              {t(note)}
            </p>
          )}
        </FieldRow>
      )}
    </PartGroup>
  )
}

/**
 * The wifis a job keeps to, or any. The file has no word for "Only these" with
 * none named, so that choice lives here until a name is added.
 */
function Wifis({ names, onChange }: { names: string[]; onChange: (next: string[] | undefined) => void }) {
  const { t } = useT()
  const [chosen, setChosen] = useState(names.length > 0)
  // Going to "Any" and back brings the names back.
  const left = useRef<string[]>([])
  const some = chosen || names.length > 0
  const write = (next: string[]) => onChange(next.length > 0 ? next : undefined)
  const pick = (next: 'any' | 'some') => {
    setChosen(next === 'some')
    if (next === 'some') return write(left.current)
    left.current = names
    write([])
  }
  return (
    <>
      <FieldRow label={t('edit.wifis')} hint={t('edit.wifisHint')}>
        <Selector<'any' | 'some'>
          scale="small"
          low
          hug
          label={t('edit.wifis')}
          value={some ? 'some' : 'any'}
          onChange={pick}
          options={[
            { value: 'any', label: t('edit.wifisAny') },
            { value: 'some', label: t('edit.wifisSome') },
          ]}
        />
      </FieldRow>
      {some && (
        <WifiNames
          names={names}
          onChange={(next) => {
            setChosen(true)
            write(next)
          }}
        />
      )}
    </>
  )
}

/** The wifis by name, each with its Remove, and a field for another. */
function WifiNames({ names, onChange }: { names: string[]; onChange: (next: string[]) => void }) {
  const { t } = useT()
  const [typed, setTyped] = useState('')
  const next = withWifi(names, typed)
  const add = () => {
    if (next.length === names.length) return
    onChange(next)
    setTyped('')
  }
  return (
    <>
      {names.map((name) => (
        <FieldRow key={name} label={name}>
          <span className="flex">
            <AskButton
              label={t('edit.remove')}
              labelKey="edit.remove"
              verb="remove"
              aria-label={`${t('edit.remove')}: ${name}`}
              onConfirm={() => onChange(names.filter((x) => x !== name))}
            />
          </span>
        </FieldRow>
      ))}
      <FieldRow
        label={t('vpn.wifi.field')}
        hint={t('vpn.wifi.fieldHint')}
        onKeyDown={(e) => e.key === 'Enter' && e.target instanceof HTMLInputElement && add()}
      >
        <Text value={typed} onChange={setTyped} label={t('vpn.wifi.field')} />
        <Button label={t('vpn.wifi.add')} labelKey="vpn.wifi.add" disabled={next.length === names.length} onClick={add} />
      </FieldRow>
    </>
  )
}
