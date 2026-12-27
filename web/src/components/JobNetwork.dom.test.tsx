// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { RawJob, WifiState } from '../lib/api'
import { VPN_PROVIDERS, type VpnTunnelState } from '../lib/vpn'
import { pick } from '../testPick'

let offered = true
let phone = false
let wifi: WifiState | null = null
const askWifiAccess = vi.fn(() => Promise.resolve())
let tunnels: VpnTunnelState[] = []

vi.mock('../lib/api', async (actual) => ({
  ...(await actual<typeof import('../lib/api')>()),
  api: {
    capabilities: () => Promise.resolve({ window: false, vpn: offered, device: phone, wifi: wifi !== null, version: 'test' }),
    wifi: () => Promise.resolve(wifi),
    askWifiAccess: () => askWifiAccess(),
    vpn: () =>
      Promise.resolve({ tunnels, providers: VPN_PROVIDERS.map((p) => ({ id: p.id, name: p.name, fields: [...p.fields] })) }),
  },
}))

const { JobNetwork } = await import('./JobNetwork')

const two: VpnTunnelState[] = [
  { id: 'custom', provider: 'custom', place: 'home.example', status: 'down', jobs: [] },
  { id: 'mullvad', provider: 'mullvad', place: 'se-got', status: 'down', jobs: [] },
]

afterEach(() => {
  cleanup()
  offered = true
  phone = false
  wifi = null
  askWifiAccess.mockClear()
  tunnels = []
})

let job: RawJob

function Job({ start = {}, across = true }: { start?: RawJob; across?: boolean }) {
  const [now, setNow] = useState(start)
  job = now
  return <JobNetwork job={now} across={across} patch={(next) => setNow((was) => ({ ...was, ...next }))} />
}

const settle = () => new Promise((r) => setTimeout(r, 20))
const toggle = (name: string) => screen.getByRole('switch', { name })
const wifis = (name: string) => within(screen.getByRole('tablist', { name: 'Wifis' })).getByRole('tab', { name })
const nothing = () => expect(screen.queryByRole('region', { name: 'Network' })).toBeNull()

describe('the networks a job on a phone uses', () => {
  it('are all of them until it says otherwise', async () => {
    phone = true
    render(<Job />)
    await screen.findByRole('region', { name: 'Network' })
    expect(toggle('Mobile data').getAttribute('aria-checked')).toBe('true')
    expect(toggle('Roaming').getAttribute('aria-checked')).toBe('true')
    expect(wifis('Any').getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByRole('textbox', { name: 'Wifi name' })).toBeNull()
  })

  it('are asked for on a phone alone, and for a job that reaches over the network', async () => {
    render(<Job />)
    await settle()
    nothing()
    cleanup()
    phone = true
    render(<Job across={false} />)
    await settle()
    nothing()
  })

  it('leave roaming out while mobile data is off, and as it was', async () => {
    phone = true
    render(<Job start={{ noRoaming: true }} />)
    await screen.findByRole('region', { name: 'Network' })
    fireEvent.click(toggle('Mobile data'))
    expect(job).toEqual({ noMobile: true, noRoaming: true })
    expect(screen.queryByRole('switch', { name: 'Roaming' })).toBeNull()
    fireEvent.click(toggle('Mobile data'))
    expect(job.noMobile).toBeUndefined()
    fireEvent.click(toggle('Roaming'))
    expect(job.noRoaming).toBeUndefined()
  })

  it('are named one by one under "Only certain ones", which without a name says nothing', async () => {
    phone = true
    render(<Job />)
    await screen.findByRole('region', { name: 'Network' })
    fireEvent.click(wifis('Only certain ones'))
    expect(job.wifis).toBeUndefined()
    const field = screen.getByRole('textbox', { name: 'Wifi name' })
    fireEvent.change(field, { target: { value: ' Home ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(job.wifis).toEqual(['Home'])
    fireEvent.change(field, { target: { value: 'Office' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(job.wifis).toEqual(['Home', 'Office'])
    fireEvent.change(field, { target: { value: 'Office' } })
    expect((screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('lose a name on the second press, and the last one leaves "Only certain ones" open for another', async () => {
    phone = true
    render(<Job start={{ wifis: ['Home'] }} />)
    const remove = await screen.findByRole('button', { name: 'Remove: Home' })
    fireEvent.click(remove)
    expect(job.wifis).toEqual(['Home'])
    fireEvent.click(remove)
    await waitFor(() => expect(job.wifis).toBeUndefined())
    expect(wifis('Only certain ones').getAttribute('aria-selected')).toBe('true')
  })

  it('come back by name when "Any" was only a detour', async () => {
    phone = true
    render(<Job start={{ wifis: ['Home'] }} />)
    await screen.findByRole('region', { name: 'Network' })
    fireEvent.click(wifis('Any'))
    expect(job.wifis).toBeUndefined()
    fireEvent.click(wifis('Only certain ones'))
    expect(job.wifis).toEqual(['Home'])
  })
})

describe('the VPN a job goes through', () => {
  it('is one of the VPNs set up, or none', async () => {
    tunnels = two
    render(<Job />)
    fireEvent.click(await screen.findByRole('combobox', { name: 'VPN' }))
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['No VPN', 'WireGuard (home.example)', 'Mullvad VPN (se-got)'])
    fireEvent.click(screen.getByRole('option', { name: 'Mullvad VPN (se-got)' }))
    await waitFor(() => expect(job.vpn).toBe('mullvad'))
  })

  it('warns that the runs fail while the VPN it names is gone', async () => {
    tunnels = two
    render(<Job start={{ vpn: 'custom-2' }} />)
    expect((await screen.findByText(/no longer set up/)).className).toContain('text-statusWarn')
  })

  it('shows the id of a VPN that is gone, the only name the job has for it', async () => {
    tunnels = two
    render(<Job start={{ vpn: 'custom-2' }} />)
    const field = await screen.findByRole('combobox', { name: 'VPN' })
    expect(field.textContent).toContain('custom-2')
  })

  it('warns that the runs fail when the VPN it names was the last one set up', async () => {
    render(<Job start={{ vpn: 'custom' }} />)
    expect((await screen.findByText(/no longer set up/)).className).toContain('text-statusWarn')
  })

  it('leaves the whole part out while none is set up', async () => {
    render(<Job />)
    await settle()
    nothing()
  })

  it('is left out on a job between two folders on this device', async () => {
    tunnels = two
    render(<Job across={false} />)
    await settle()
    nothing()
  })

  it('stays, so it can be set to none, on a job between two folders that names a VPN', async () => {
    tunnels = two
    render(<Job start={{ vpn: 'custom' }} across={false} />)
    expect(await screen.findByRole('combobox', { name: 'VPN' })).toBeTruthy()
  })

  it('stays, so it can be set to none, on a job with a VPN where there is none', async () => {
    offered = false
    render(<Job start={{ vpn: 'custom' }} />)
    expect(await screen.findByText(/no built-in VPN on this device/)).toBeTruthy()
    await pick(document.body, 'VPN', 'No VPN')
    await waitFor(() => expect(job.vpn).toBeUndefined())
  })
})

describe('the wifis a job on a laptop starts on', () => {
  it('stand without the switches for mobile data', async () => {
    wifi = { name: 'Home', denied: false }
    render(<Job />)
    await screen.findByRole('region', { name: 'Network' })
    expect(wifis('Any').getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('take the one the laptop is on with a click', async () => {
    wifi = { name: 'Home', denied: false }
    render(<Job />)
    await screen.findByRole('region', { name: 'Network' })
    fireEvent.click(wifis('Only certain ones'))
    fireEvent.click(await screen.findByRole('button', { name: 'Add the current wifi' }))
    expect(job.wifis).toEqual(['Home'])
    expect(screen.queryByRole('button', { name: 'Add the current wifi' })).toBeNull()
  })

  it('ask for access where the system keeps the name back', async () => {
    wifi = { name: '', denied: true }
    render(<Job start={{ wifis: ['Home'] }} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Allow access' }))
    expect(askWifiAccess).toHaveBeenCalledOnce()
    wifi = { name: 'Office', denied: false }
    fireEvent.focus(window)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Allow access' })).toBeNull())
    expect(screen.getByRole('button', { name: 'Add the current wifi' })).toBeTruthy()
  })

  it('are left out for folders on the laptop itself', async () => {
    wifi = { name: 'Home', denied: false }
    render(<Job across={false} />)
    await settle()
    nothing()
  })
})
