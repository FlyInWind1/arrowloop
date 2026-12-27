import { Button } from '@glimstone/react/Button'
import { Selector } from '@glimstone/react/Selector'
import { useEffect, useRef, useState } from 'react'

import { api, type RawJob, type WifiState } from '../lib/api'
import { Toggle } from '../lib/glimstone/Toggle'
import { useT } from '../lib/i18n'
import { withWifi } from '../lib/jobNetwork'
import { tunnelName, vpnChoiceNote, type VpnState } from '../lib/vpn'
import { AskButton } from './AskButton'
import { Choice, FieldRow, Text } from './Field'
import { PartGroup } from './JobParts'

/** What this instance has to choose from: whether it is a phone or has a wifi of its own, and its VPNs. */
type Offers = { phone: boolean; wifi: boolean; vpn: boolean; state?: VpnState }

/**
 * Which networks a job's runs use, for a job with a side across one, since
 * folders on this device never touch any. Mobile data and roaming are asked for
 * where the engine runs on a phone, wifis on a laptop as well. A job that names
 * a VPN where it does nothing, or one that is gone, keeps the choice, so it can
 * be set to none.
 */
export function JobNetwork({ job, across, patch }: { job: RawJob; across: boolean; patch: (next: Partial<RawJob>) => void }) {
  const { t } = useT()
  const [offers, setOffers] = useState<Offers | null>(null)
  useEffect(() => {
    api
      .capabilities()
      .then(async (c) => setOffers({ phone: !!c.device, wifi: !!c.wifi, vpn: !!c.vpn, state: c.vpn ? await api.vpn() : undefined }))
      .catch(() => setOffers(null))
  }, [])
  if (!offers) return null

  const through = typeof job.vpn === 'string' ? job.vpn : ''
  const tunnels = offers.state?.tunnels ?? []
  const mobile = across && offers.phone
  const wifis = across && (offers.phone || offers.wifi)
  const choosesVpn = through !== '' || (across && tunnels.length > 0)
  if (!wifis && !choosesVpn) return null
  const note = vpnChoiceNote(offers.vpn, tunnels, through)

  return (
    <PartGroup title={t('edit.network')} data-new="job-network">
      {mobile && (
        <>
          <FieldRow label={t('edit.mobileData')} hint={t('edit.mobileDataHint')}>
            <Toggle checked={!job.noMobile} onChange={(on) => patch({ noMobile: on ? undefined : true })} label={t('edit.mobileData')} hideLabel />
          </FieldRow>
          {!job.noMobile && (
            <FieldRow label={t('edit.roaming')}>
              <Toggle checked={!job.noRoaming} onChange={(on) => patch({ noRoaming: on ? undefined : true })} label={t('edit.roaming')} hideLabel />
            </FieldRow>
          )}
        </>
      )}
      {wifis && <Wifis names={job.wifis ?? []} here={offers.wifi} onChange={(wifis) => patch({ wifis })} />}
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
 * The wifis a job keeps to, or any. The file has no word for "Only certain ones" with
 * none named, so that choice lives here until a name is added. `here` is for a
 * laptop, which can offer the wifi it is on.
 */
function Wifis({ names, here, onChange }: { names: string[]; here: boolean; onChange: (next: string[] | undefined) => void }) {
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
      <FieldRow label={t('edit.wifis')} hint={t(here ? 'edit.wifisCableHint' : 'edit.wifisHint')}>
        <Selector<'one', 'any' | 'some'>
          value={some ? 'some' : 'any'}
          onChange={pick}
          items={[
            { id: 'any', label: t('edit.wifisAny') },
            { id: 'some', label: t('edit.wifisSome') },
          ]}
        />
      </FieldRow>
      {some && (
        <WifiNames
          names={names}
          here={here}
          onChange={(next) => {
            setChosen(true)
            write(next)
          }}
        />
      )}
    </>
  )
}

/** The wifis by name, each with its Remove, the one the laptop is on, and a field for another. */
function WifiNames({ names, here, onChange }: { names: string[]; here: boolean; onChange: (next: string[]) => void }) {
  const { t } = useT()
  const [typed, setTyped] = useState('')
  const now = useWifi(here)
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
      {now?.denied && (
        <FieldRow label={t('vpn.wifi.askTitle')}>
          <Button label={t('vpn.wifi.grant')} labelKey="vpn.wifi.grant" onClick={() => void api.askWifiAccess().catch(() => undefined)} />
          <p role="status" className="basis-full text-subline text-statusWarn">
            {t('edit.wifisAccess')}
          </p>
        </FieldRow>
      )}
      {now?.name && !names.includes(now.name) && (
        <FieldRow label={now.name}>
          <Button label={t('vpn.wifi.addCurrent')} labelKey="vpn.wifi.addCurrent" onClick={() => onChange(withWifi(names, now.name))} />
        </FieldRow>
      )}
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

/** The wifi this laptop is on, read again when the window comes back from the system's settings. */
function useWifi(here: boolean): WifiState | null {
  const [now, setNow] = useState<WifiState | null>(null)
  useEffect(() => {
    if (!here) return
    const read = () =>
      api
        .wifi()
        .then(setNow)
        .catch(() => setNow(null))
    void read()
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [here])
  return now
}
