// @vitest-environment jsdom
// The relay card offers four routes on one row, and each says what it is,
// what it needs and how a message travels on it.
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

function card(r: Partial<RelayConfig> = {}, g: Partial<ConnectInfo> = {}) {
  const onRelay = vi.fn()
  render(<RelayCard group={{ ...group, ...g }} relay={{ ...relay, ...r }} stage="paired" hueIndex={6} onRelay={onRelay} onRefresh={() => {}} />)
  return onRelay
}

function text() {
  return document.body.textContent ?? ''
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
  it('offers the four routes in one picker', () => {
    card()
    const picker = screen.getByRole('radiogroup', { name: en['relay.title'] })
    expect(within(picker).getAllByRole('radio').map((t) => t.textContent)).toEqual([
      en['relay.project'],
      en['relay.own'],
      en['relay.instanceName'],
      en['relay.off'],
    ])
  })

  it('says what the project relay is and that it needs nothing but pairing', () => {
    card()
    expect(text()).toContain(en['relay.projectSentence'].replace('{host}', 'parleyport.halleluja.design'))
    expect(text()).toContain(en['relay.projectNeed'])
    expect(en['relay.projectNeed']).toContain('pair your instance')
    expect(screen.getByRole('img', { name: en['relay.pic.relay'] })).toBeTruthy()
  })

  it('names the limits of the project relay as a point of their own', () => {
    card()
    const limit = screen.getByText(en['relay.projectLimit']).closest('li')!
    const sentence = screen.getByText(en['relay.projectSentence'].replace('{host}', 'parleyport.halleluja.design')).closest('li')!
    expect(limit).not.toBe(sentence)
    expect(sentence.textContent).not.toContain('2 GB')
  })

  it('says under the limits how much of the daily allowance the group used today', () => {
    card({ usage: { used: 800_000_000, daily: 2_000_000_000 } })
    const usage = document.querySelector('[data-relay-fact="usage"]')!
    expect(usage.textContent).toBe('Today 0.8 GB of 2 GB')
    expect(usage.previousElementSibling!.textContent).toBe(en['relay.projectLimit'])
  })

  it('names no usage where the relay sets no daily limit', () => {
    card({ mode: 'own', relayUrl: 'wss://relay.example.org' })
    expect(document.querySelector('[data-relay-fact="usage"]')).toBeNull()
  })

  it("shows today's use of an own relay with a daily limit but not the project's limits", () => {
    card({ mode: 'own', relayUrl: 'wss://relay.example.org', usage: { used: 300_000_000, daily: 300_000_000 } })
    expect(document.querySelector('[data-relay-fact="usage"]')?.textContent).toBe('Today 300 MB of 300 MB')
    expect(text()).not.toContain(en['relay.projectLimit'])
  })

  it('asks for the address of an own relay', () => {
    card({ mode: 'own', relayUrl: 'wss://relay.example.org' })
    expect(text()).toContain(en['relay.ownSentence'])
    expect(text()).toContain(en['relay.ownNeed'])
    expect((screen.getByRole('textbox', { name: en['relay.address'] }) as HTMLInputElement).value).toBe('wss://relay.example.org')
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('lets this instance serve the relay of its group and counts who is on it', () => {
    card({ serve: true, serveUrl: 'https://nas.example.org', serveClients: 2 })
    expect(screen.getByRole('radio', { name: en['relay.instanceName'] }).getAttribute('aria-checked')).toBe('true')
    expect(text()).toContain(en['relay.instanceSub'])
    expect(text()).toContain(en['relay.instanceNeed'])
    expect(text()).toContain(en['relay.instanceCert'])
    expect((screen.getByRole('textbox', { name: en['relay.serveAddress'] }) as HTMLInputElement).value).toBe('https://nas.example.org')
    expect(text()).toContain(en['relay.serveClients'].replace('{count}', '2'))
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.getByRole('img', { name: en['relay.pic.instance'] })).toBeTruthy()
  })

  it('reads an address at the path an instance serves under as an own relay', () => {
    card({ mode: 'own', relayUrl: 'https://nas.example.org/relay/connect' })
    expect(screen.getByRole('radio', { name: en['relay.own'] }).getAttribute('aria-checked')).toBe('true')
    expect((screen.getByRole('textbox', { name: en['relay.address'] }) as HTMLInputElement).value).toBe('https://nas.example.org/relay/connect')
  })

  it('offers no instance route where nobody reaches this instance', () => {
    card({ canServe: false }, { deployment: 'desktop' })
    expect(screen.queryByRole('radio', { name: en['relay.instanceName'] })).toBeNull()
  })

  it('serves the relay at the address the browser shows when the instance route is picked', async () => {
    const onRelay = card({ mode: 'own', relayUrl: 'wss://relay.example.org' })
    fireEvent.click(screen.getByRole('radio', { name: en['relay.instanceName'] }))
    expect(saveRelay).toHaveBeenCalledWith({ mode: 'project', serve: true, serveUrl: window.location.origin })
    await vi.waitFor(() => expect(onRelay).toHaveBeenCalled())
  })

  it('keeps an address it served at before', () => {
    card({ serveUrl: 'https://nas.example.org' })
    fireEvent.click(screen.getByRole('radio', { name: en['relay.instanceName'] }))
    expect(saveRelay).toHaveBeenCalledWith({ serve: true, serveUrl: 'https://nas.example.org' })
  })

  it('stops serving when another route is picked', () => {
    card({ serve: true, serveUrl: 'https://nas.example.org' })
    fireEvent.click(screen.getByRole('radio', { name: en['relay.own'] }))
    expect(saveRelay).toHaveBeenCalledWith({ mode: 'own', serve: false })
  })

  it('saves the address the others reach a serving instance at', async () => {
    vi.useFakeTimers()
    card({ serve: true, serveUrl: 'https://nas.example.org' })
    fireEvent.change(screen.getByRole('textbox', { name: en['relay.serveAddress'] }), { target: { value: 'https://loop.example.org' } })
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(saveRelay).toHaveBeenLastCalledWith({ serveUrl: 'https://loop.example.org' })
  })

  it('warns that an address without TLS carries the relay key in the clear', () => {
    card({ mode: 'own', relayUrl: 'http://192.168.1.20:8420/relay/connect' })
    expect(text()).toContain(en['relay.plaintextWarning'])
  })

  it('lists what to check while the relay of a serving instance cannot be reached', () => {
    card({ serve: true, serveUrl: 'https://nas.example.org', connected: false })
    const check = document.querySelector('[data-relay="check"]')!
    expect(check.textContent).toContain(en['pairing.relayCheckOwn'])
    expect(document.querySelector('[data-relay="state"]')!.textContent).toBe(en['relay.notConnected'])
  })

  it('keeps the address being typed when an earlier one comes back saved', async () => {
    const answers: ((r: RelayConfig) => void)[] = []
    saveRelay.mockImplementation(() => new Promise<RelayConfig>((resolve) => answers.push(resolve)))
    function Page() {
      const [r, setR] = useState<RelayConfig>({ ...relay, mode: 'own', relayUrl: 'wss://relay.example.org' })
      return <RelayCard group={group} relay={r} stage="paired" hueIndex={6} onRelay={setR} onRefresh={() => {}} />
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
  })

  it('speaks the words the rest of ArrowLoop uses for the relay', async () => {
    localStorage.setItem('arrowloop.lang', 'pl')
    try {
      render(
        <I18nProvider>
          <RelayCard group={group} relay={relay} stage="paired" hueIndex={6} onRelay={() => {}} onRefresh={() => {}} />
        </I18nProvider>,
      )
      expect(await screen.findByRole('radio', { name: pl['relay.own'] })).toBeTruthy()
      expect(screen.getByRole('radiogroup', { name: pl['relay.title'] })).toBeTruthy()
    } finally {
      localStorage.clear()
    }
  })

  it('says only that there is no relay when none is chosen', () => {
    card({ mode: 'off' })
    expect(text()).toContain(en['relay.offSentence'])
    expect(text()).toContain(en['relay.offNeed'])
    expect(screen.getByRole('img', { name: en['relay.pic.off'] })).toBeTruthy()
    expect(document.querySelector('[data-relay="check"]')).toBeNull()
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

  it('lists what the relay sees and what it does not among the facts', () => {
    card()
    expect(document.querySelector('[data-relay-fact="sees"]')?.textContent).toContain(en['relay.sees'])
    expect(document.querySelector('[data-relay-fact="hidden"]')?.textContent).toContain(en['relay.notSees'])
    expect(document.querySelector('[data-relay="sees"]')).toBeNull()
  })
})
