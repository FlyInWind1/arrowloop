// @vitest-environment jsdom
// The relay card offers three ways in one picker, says how the chosen one is
// doing under its picture and keeps the rest in its window.
import { componentText } from '@glimstone/core'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ConnectInfo, RelayConfig } from '../../../lib/api'

const saveRelay = vi.fn()
vi.mock('../../../lib/api', async (original) => ({
  ...(await original<typeof import('../../../lib/api')>()),
  api: { saveRelay: (change: unknown) => saveRelay(change) },
}))

import { en, I18nProvider } from '../../../lib/i18n'
import pl from '../../../lib/locales/pl'
import { RelayCard } from './RelayCard'

// jsdom has no ResizeObserver, which the relay selector measures its room with.
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

const PROJECT = 'wss://parleyport.halleluja.design/relay/connect'

const group: ConnectInfo = {
  active: true,
  connected: false,
  passwordSet: true,
  relayMode: 'project',
  relayUrl: PROJECT,
  projectRelayUrl: PROJECT,
  name: 'nas',
  deployment: 'container',
  members: [],
  away: [],
  joinedAgo: 600,
  memberSeen: true,
  pending: [],
  awaiting: false,
  behind: [],
  fingerprint: 'aaaa bbbb cccc dddd',
}

const relay: RelayConfig = {
  mode: 'project',
  relayUrl: '',
  projectRelayUrl: PROJECT,
  connected: true,
  serve: false,
  serveUrl: '',
  serveClients: 0,
  canServe: true,
}

function card(r: Partial<RelayConfig> = {}, g: Partial<ConnectInfo> = {}, onRefresh: () => Promise<unknown> = () => Promise.resolve()) {
  const onRelay = vi.fn()
  render(<RelayCard group={{ ...group, ...g }} relay={{ ...relay, ...r }} hueIndex={6} onRelay={onRelay} onRefresh={onRefresh} />)
  return onRelay
}

function text() {
  return document.body.textContent ?? ''
}

function state() {
  return document.querySelector('[data-relay="state"]')!.textContent
}

function said() {
  return document.querySelector('[data-relay="said"]')?.textContent
}

function openWindow() {
  fireEvent.click(screen.getByRole('button', { name: en['relay.more'] }))
}

beforeEach(() => {
  saveRelay.mockReset()
  saveRelay.mockImplementation((change: Partial<RelayConfig>) => Promise.resolve({ ...relay, ...change }))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('the relay card', () => {
  it('offers the three ways in one picker', () => {
    card()
    const picker = screen.getByRole('radiogroup', { name: en['relay.title'] })
    expect(within(picker).getAllByRole('radio').map((t) => t.textContent)).toEqual([
      en['relay.project'],
      en['relay.own'],
      en['relay.instance'],
    ])
  })

  it('says what ParleyPort is and that the instances reach each other through it', () => {
    card()
    expect(text()).toContain(en['relay.projectSentence'])
    expect(text()).toContain(en['relay.projectLimits'])
    expect(screen.getByRole('img', { name: en['relay.picRelay'] })).toBeTruthy()
    expect(state()).toBe(en['relay.connected'])
    expect(said()).toBe(en['relay.okProject'])
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('keeps how files travel, the setup and what the relay sees in a window named after the way', () => {
    card()
    expect(document.querySelector('[data-relay="routes"]')).toBeNull()
    openWindow()
    expect(screen.getByRole('dialog', { name: en['relay.moreProject'] })).toBeTruthy()
    expect(document.querySelector('[data-relay="routes"]')!.textContent).toContain(en['relay.routeLan'])
    expect(document.querySelector('[data-relay="setup"]')!.textContent).toContain(en['relay.setupProject'])
    const sees = document.querySelector('[data-relay="sees"]')!
    expect(sees.querySelector('p')!.textContent).toBe(en['relay.seesLead'])
    expect(sees.textContent).toContain(en['relay.seesIp'])
    expect(document.querySelector('[data-relay="hidden"]')!.textContent).toContain(en['relay.notSeesWords'])
  })

  it("counts today's traffic against ParleyPort's daily limit with a meter and says why there is one", () => {
    card({ usage: { used: 340_000_000, daily: 2_000_000_000 } })
    const count = document.querySelector('[data-relay="count"]')!
    expect(count.querySelector('.glim-num')?.textContent).toBe("Transferred today: 340 MB of 2 GB. Everyone shares the project's relay, so what it passes on has a daily limit.")
    expect(count.querySelector('[role="meter"], [role="progressbar"]')).not.toBeNull()
  })

  it('names the instance whose relay the group follows, without ParleyPort or its limits', () => {
    card({ mode: 'project', follows: 'Cellar', usage: { used: 340_000_000, daily: 2_000_000_000 } })
    expect(said()).toBe('Your instances reach each other through your instance Cellar.')
    expect(text()).toContain('Your instance Cellar serves your group as its relay.')
    expect(text()).not.toContain('no daily limit')
    expect(text()).not.toContain(en['relay.projectLimits'])
    expect(document.querySelector('[data-relay="count"]')!.textContent).toBe(en['relay.noLimitOwn'])
    openWindow()
    expect(screen.getByRole('dialog', { name: 'All about the relay of Cellar' })).toBeTruthy()
    const routes = document.querySelector('[data-relay="routes"]')!.textContent
    expect(routes).toContain(en['relay.routeYggdrasilInstance'])
    expect(routes).not.toContain(en['relay.routeYggdrasil'])
    const setup = document.querySelector('[data-relay="setup"]')!.textContent
    expect(setup).toContain('Your instance Cellar serves the group as its relay')
    expect(setup).not.toContain(en['relay.setupProject'])
    expect(text()).toContain('Does a firewall or DNS filter block the address of Cellar?')
    expect(text()).not.toContain(en['relay.checkProjectFilter'])
  })

  it('names the instance a self-hosted relay was taken over from', () => {
    card({ mode: 'own', relayUrl: 'wss://relay.example.org/relay/connect', connected: true, from: 'Cellar' })
    expect(said()).toBe('Your instances reach each other through your ParleyPort at relay.example.org, which Cellar entered for the group.')
    expect(text()).toContain('Cellar entered this ParleyPort for the whole group, and every instance follows it.')
  })

  it('says a self-hosted relay has no data limit, whatever it carried today', () => {
    card({ mode: 'own', relayUrl: 'wss://relay.example.org', usage: { used: 1_200_000_000, daily: 0 } })
    const count = document.querySelector('[data-relay="count"]')!
    expect(count.textContent).toBe(en['relay.noLimitOwn'])
    expect(count.querySelector('[role="meter"], [role="progressbar"]')).toBeNull()
  })

  it("says there is no data limit while every reached member goes around ParleyPort's relay", () => {
    const usage = { used: 340_000_000, daily: 2_000_000_000 }
    const member = { id: 'a', name: 'Tower', deployment: 'container', approved: true, reached: true } as const
    card({ usage }, { members: [{ ...member, route: 'lan' }] })
    expect(document.querySelector('[data-relay="count"]')!.textContent).toBe(en['relay.noLimitLan'])
    cleanup()
    card({ usage }, { members: [{ ...member, route: 'lan' }, { ...member, id: 'b', route: 'yggdrasil' }] })
    expect(document.querySelector('[data-relay="count"]')!.textContent).toBe(en['relay.noLimitYggdrasil'])
    cleanup()
    card({ usage }, { members: [{ ...member, route: 'relay' }] })
    expect(document.querySelector('[data-relay="count"] .glim-num')!.textContent).toBe("Transferred today: 340 MB of 2 GB. Everyone shares the project's relay, so what it passes on has a daily limit.")
  })

  it('tells the Yggdrasil step for the picked way, with the limit only on ParleyPort', () => {
    card()
    openWindow()
    expect(document.querySelector('[data-relay="routes"]')!.textContent).toContain(en['relay.routeYggdrasil'])
    cleanup()
    card({ mode: 'own', relayUrl: 'wss://relay.example.org' })
    openWindow()
    const own = document.querySelector('[data-relay="routes"]')!.textContent
    expect(own).toContain(en['relay.routeYggdrasilOwn'])
    expect(own).not.toContain(en['relay.routeYggdrasil'])
  })

  it('heads the window with the way across both groups, the app logo on this instance, and shows Info beside Setup', () => {
    card({ serve: true, serveUrl: 'https://nas.example.org' })
    openWindow()
    const groups = [...document.querySelectorAll('[data-relay-group]')]
    expect(groups.map((g) => g.querySelector('h3')!.textContent)).toEqual([en['relay.groupInfo'], en['relay.groupSetup']])
    const way = document.querySelector('.glim-relay-window [data-relay="way"]')!
    expect(groups.some((g) => g.contains(way))).toBe(false)
    expect(way.compareDocumentPosition(groups[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(way.querySelector('img')!.getAttribute('src')).toMatch(/^data:image\/svg\+xml,/)
    expect(groups[1].querySelector('[data-relay="setup"]')).not.toBeNull()
  })

  it('asks for the address of a self-hosted ParleyPort and offers its Docker command in the window', () => {
    card({ mode: 'own', relayUrl: 'wss://relay.example.org' })
    expect(text()).toContain(en['relay.ownSentence'])
    expect((screen.getByRole('textbox', { name: en['relay.address'] }) as HTMLInputElement).value).toBe('wss://relay.example.org')
    expect(said()).toBe(en['relay.okOwn'].replace('{host}', 'relay.example.org'))
    openWindow()
    const setup = document.querySelector('[data-relay="setup"]') as HTMLElement
    expect((within(setup).getByRole('textbox') as HTMLInputElement).value).toContain('junkerderprovinz/parleyport')
    expect(setup.textContent).toContain(en['relay.setupOwnAddress'].replace('{field}', en['relay.address']))
  })

  it('takes a SOCKS5 proxy for a self-hosted ParleyPort and saves it once typing stops', async () => {
    saveRelay.mockResolvedValue({ ...relay, mode: 'own', relayProxy: 'socks5h://127.0.0.1:9050' })
    vi.useFakeTimers()
    card({ mode: 'own', relayUrl: 'wss://relay.example.org', relayProxy: 'socks5://10.0.0.2:1080' })
    const box = screen.getByRole('textbox', { name: en['relay.proxy'] }) as HTMLInputElement
    expect(box.value).toBe('socks5://10.0.0.2:1080')
    const proxy = document.querySelector('[data-relay="proxy"]')!
    expect(within(proxy as HTMLElement).getByRole('img', { name: en['relay.proxyHint'] })).toBeTruthy()
    expect(proxy.querySelector('p')).toBeNull()

    fireEvent.change(box, { target: { value: 'socks5h://127.0.0.1:9050' } })
    expect(saveRelay).not.toHaveBeenCalled()
    await act(async () => {
      await vi.runOnlyPendingTimersAsync()
    })
    expect(saveRelay).toHaveBeenCalledWith({ relayProxy: 'socks5h://127.0.0.1:9050' })
  })

  it('shows why a proxy was refused under its field', async () => {
    saveRelay.mockRejectedValue(new Error('"tor:9050" has to start with socks5:// or socks5h://'))
    vi.useFakeTimers()
    card({ mode: 'own', relayUrl: 'wss://relay.example.org' })
    fireEvent.change(screen.getByRole('textbox', { name: en['relay.proxy'] }), { target: { value: 'tor:9050' } })
    await act(async () => {
      await vi.runOnlyPendingTimersAsync()
    })
    expect(text()).toContain('has to start with socks5://')
  })

  it('asks for no proxy on the project relay', () => {
    card()
    expect(screen.queryByRole('textbox', { name: en['relay.proxy'] })).toBeNull()
  })

  it('says at its field that the address is missing while a self-hosted ParleyPort has none', () => {
    card({ mode: 'own', relayUrl: '', connected: false })
    expect(state()).toBe(en['relay.notConnected'])
    expect(document.querySelector('[data-relay="address"]')!.textContent).toContain(en['relay.addressMissing'])
    expect(said()).toBe(en['relay.unsetOwn'])
  })

  it('lets this instance serve the relay of its group without asking for an address', () => {
    card({ serve: true, serveUrl: 'https://nas.example.org', serveClients: 2 })
    expect(screen.getByRole('radio', { name: en['relay.instance'] }).getAttribute('aria-checked')).toBe('true')
    expect(text()).toContain(en['relay.instanceSentence'])
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByRole('img', { name: en['relay.picInstance'].replace('{app}', 'ArrowLoop') })).toBeTruthy()
    openWindow()
    expect(document.querySelector('[data-relay="setup"]')!.textContent).toContain(en['relay.setupInstancePath'])
  })

  it('reads an address at the path an instance serves under as a self-hosted relay', () => {
    card({ mode: 'own', relayUrl: 'https://nas.example.org/relay/connect' })
    expect(screen.getByRole('radio', { name: en['relay.own'] }).getAttribute('aria-checked')).toBe('true')
    expect((screen.getByRole('textbox', { name: en['relay.address'] }) as HTMLInputElement).value).toBe('https://nas.example.org/relay/connect')
  })

  it('offers no instance way where nobody reaches this instance', () => {
    card({ canServe: false }, { deployment: 'desktop' })
    expect(screen.queryByRole('radio', { name: en['relay.instance'] })).toBeNull()
  })

  it('serves the relay at the address the browser shows when the instance way is picked', async () => {
    const onRelay = card({ mode: 'own', relayUrl: 'wss://relay.example.org' })
    fireEvent.click(screen.getByRole('radio', { name: en['relay.instance'] }))
    expect(saveRelay).toHaveBeenCalledWith({ mode: 'project', serve: true, serveUrl: window.location.origin })
    await vi.waitFor(() => expect(onRelay).toHaveBeenCalled())
  })

  it('keeps an address it served at before', () => {
    card({ serveUrl: 'https://nas.example.org' })
    fireEvent.click(screen.getByRole('radio', { name: en['relay.instance'] }))
    expect(saveRelay).toHaveBeenCalledWith({ serve: true, serveUrl: 'https://nas.example.org' })
  })

  it('stops serving when another way is picked', () => {
    card({ serve: true, serveUrl: 'https://nas.example.org' })
    fireEvent.click(screen.getByRole('radio', { name: en['relay.own'] }))
    expect(saveRelay).toHaveBeenCalledWith({ mode: 'own', serve: false })
  })

  it('names each way the reached members take once, before the state', () => {
    card(
      {},
      {
        members: [
          { id: 'a', name: 'Tower', deployment: 'container', approved: true, reached: true, route: 'yggdrasil' },
          { id: 'b', name: 'Desk', deployment: 'desktop', approved: true, reached: true, route: 'lan' },
          { id: 'c', name: 'Attic', deployment: 'server', approved: true, reached: true, route: 'lan' },
          { id: 'd', name: 'Pocket', deployment: 'phone', approved: false, reached: true, route: 'relay' },
        ],
      },
    )
    const top = [...document.querySelectorAll('[data-relay="picture"] [data-relay="via"], [data-relay="picture"] [data-relay="state"]')]
    expect(top.map((b) => b.getAttribute('data-relay'))).toEqual(['via', 'via', 'state'])
    expect(top.slice(0, 2).map((b) => b.textContent)).toEqual([en['pairing.routeLan'], en['pairing.routeYggdrasil']])
  })

  it('names no way while no member is reached', () => {
    card({}, { members: [{ id: 'd', name: 'Pocket', deployment: 'phone', approved: false, reached: false }] })
    expect(document.querySelector('[data-relay="via"]')).toBeNull()
    expect(state()).toBe(en['relay.connected'])
  })

  it('warns that an address without TLS carries the relay key in the clear', () => {
    card({ mode: 'own', relayUrl: 'http://192.168.1.20:8420/relay/connect' })
    expect(text()).toContain(en['relay.plaintextWarning'])
  })

  it('lets the warning about an address without TLS be closed for that address only', () => {
    try {
      card({ mode: 'own', relayUrl: 'http://192.168.1.20:8420/relay/connect' })
      fireEvent.click(screen.getByRole('button', { name: componentText('en').notice.dismiss }))
      expect(text()).not.toContain(en['relay.plaintextWarning'])
      cleanup()
      card({ mode: 'own', relayUrl: 'http://192.168.1.20:8420/relay/connect' })
      expect(text()).not.toContain(en['relay.plaintextWarning'])
      cleanup()
      card({ mode: 'own', relayUrl: 'ws://192.168.1.30:8420/relay/connect' })
      expect(text()).toContain(en['relay.plaintextWarning'])
    } finally {
      localStorage.clear()
    }
  })

  it('lists what to check while the others cannot reach a serving instance', () => {
    card({ serve: true, serveUrl: 'https://nas.example.org', connected: false })
    expect(state()).toBe(en['relay.notConnected'])
    expect(said()).toBe(en['relay.failInstance'])
    openWindow()
    expect(document.querySelector('[data-relay="check"]')!.textContent).toContain(en['relay.checkInstanceProxy'])
  })

  it('says it is checking until the page has read the relay again', async () => {
    let done = () => {}
    card({ connected: false }, {}, () => new Promise<void>((resolve) => (done = resolve)))
    fireEvent.click(screen.getByRole('button', { name: en['relay.checkAgain'] }))
    expect(state()).toBe(en['relay.checking'])
    expect(said()).toBe(en['relay.checkingSaid'])
    await act(async () => done())
    expect(state()).toBe(en['relay.notConnected'])
  })

  it('names no relay before this instance is in a group', () => {
    card({}, { active: false })
    expect(state()).toBe(en['relay.noGroup'])
    expect(said()).toBeUndefined()
  })

  it('keeps the address being typed when an earlier one comes back saved', async () => {
    const answers: ((r: RelayConfig) => void)[] = []
    saveRelay.mockImplementation(() => new Promise<RelayConfig>((resolve) => answers.push(resolve)))
    function Page() {
      const [r, setR] = useState<RelayConfig>({ ...relay, mode: 'own', relayUrl: 'wss://relay.example.org' })
      return <RelayCard group={group} relay={r} hueIndex={6} onRelay={setR} onRefresh={() => Promise.resolve()} />
    }
    vi.useFakeTimers()
    render(<Page />)
    const box = screen.getByRole('textbox', { name: en['relay.address'] }) as HTMLInputElement

    fireEvent.change(box, { target: { value: 'wss://relay.example.net' } })
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    fireEvent.change(box, { target: { value: 'wss://relay.example.net:8443' } })
    await act(async () => {
      answers[0]({ ...relay, mode: 'own', relayUrl: 'wss://relay.example.net' })
      await vi.runOnlyPendingTimersAsync()
    })

    expect(box.value).toBe('wss://relay.example.net:8443')
    expect(saveRelay).toHaveBeenLastCalledWith({ relayUrl: 'wss://relay.example.net:8443' })
  })

  it('speaks the words the rest of ArrowLoop uses for the relay, down to the cross of its warning', async () => {
    localStorage.setItem('arrowloop.lang', 'pl')
    try {
      render(
        <I18nProvider>
          <RelayCard group={group} relay={relay} hueIndex={6} onRelay={() => {}} onRefresh={() => Promise.resolve()} />
        </I18nProvider>,
      )
      expect(await screen.findByRole('radio', { name: pl['relay.own'] })).toBeTruthy()
      expect(screen.getByRole('radiogroup', { name: pl['relay.title'] })).toBeTruthy()
      cleanup()
      render(
        <I18nProvider>
          <RelayCard
            group={group}
            relay={{ ...relay, mode: 'own', relayUrl: 'http://192.168.1.20:8420/relay/connect' }}
            hueIndex={6}
            onRelay={() => {}}
            onRefresh={() => Promise.resolve()}
          />
        </I18nProvider>,
      )
      expect(await screen.findByRole('button', { name: componentText('pl').notice.dismiss })).toBeTruthy()
    } finally {
      localStorage.clear()
    }
  })

  it('draws both instances in the route picture with the ArrowLoop logo', () => {
    card()
    const marks = [...document.querySelectorAll('.glim-relay-pic image')].map((i) => i.getAttribute('href') ?? '')
    expect(marks).toHaveLength(2)
    for (const href of marks) {
      expect(href).toMatch(/^data:image\/svg\+xml,/)
      expect(decodeURIComponent(href)).toContain('<svg')
    }
  })
})
