// @vitest-environment jsdom
// The Pairing tile walks one instance through making the twelve words and
// another through entering them, then lists who waits for approval.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ConnectInfo, RelayConfig } from '../../lib/api'
import type { FortressInfo } from '../../lib/fortress'

const connect = vi.fn()
const relay = vi.fn()
const makePhrase = vi.fn()
const joinGroup = vi.fn()
const approveMember = vi.fn()
const revealPhrase = vi.fn()
const fortress = vi.fn()
const removeMember = vi.fn()
const instances = vi.fn()
let heard: ((ev: { job: string; phase: string }) => void) | null = null
vi.mock('../../lib/api', async (original) => ({
  ...(await original<typeof import('../../lib/api')>()),
  api: {
    connect: () => connect(),
    relay: () => relay(),
    makePhrase: () => makePhrase(),
    joinGroup: (phrase: string) => joinGroup(phrase),
    approveMember: (id: string) => approveMember(id),
    revealPhrase: () => revealPhrase(),
    fortress: () => fortress(),
    leaveGroup: vi.fn(),
    refuseMember: vi.fn(),
    removeMember: (id: string) => removeMember(id),
    renameInstance: vi.fn(),
    saveRelay: vi.fn(),
    instances: () => instances(),
    watch: (onEvent: (ev: { job: string; phase: string }) => void) => {
      heard = onEvent
      return () => {
        heard = null
      }
    },
  },
}))

import { fortressText, RELAY_ROUTES, relayViaBadges } from '@glimstone/core'
import { SignInReauthWindow } from '@glimstone/react/SignInReauthWindow'

import { ApiError } from '../../lib/api'
import { de, en, useT } from '../../lib/i18n'
import { relayText } from '../../lib/relayText'
import { reauthClient } from '../../lib/signIn'
import { reauthText } from '../../lib/signInWords'
import { PairingPage } from './PairingPage'

/** The tile with the password question the app draws over every page. */
function WithQuestion() {
  const { t } = useT()
  return (
    <>
      <PairingPage />
      <SignInReauthWindow api={reauthClient} text={reauthText(t)} />
    </>
  )
}

// jsdom has no ResizeObserver, which the relay selector measures its room with.
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

const WORDS = 'orbit wagon lemon crisp absent tunnel galaxy harbor pencil ribbon velvet yellow'

const outside: ConnectInfo = {
  active: false,
  connected: false,
  passwordSet: true,
  relayMode: 'project',
  relayUrl: 'wss://parleyport.halleluja.design/relay/connect',
  projectRelayUrl: 'wss://parleyport.halleluja.design/relay/connect',
  name: 'nas',
  deployment: 'container',
  members: [],
  away: [],
  joinedAgo: 0,
  memberSeen: false,
  pending: [],
  awaiting: false,
  behind: [],
  fingerprint: '',
}

const relayConfig: RelayConfig = {
  mode: 'project',
  relayUrl: '',
  projectRelayUrl: 'wss://parleyport.halleluja.design/relay/connect',
  connected: false,
  serve: false,
  serveUrl: '',
  serveClients: 0,
  canServe: true,
}

/** The connection row the Instances card draws for an instance of the group. */
function instanceRow(name: string): HTMLElement {
  const row = screen.getByRole('group', { name })
  expect(row.getAttribute('data-glim')).toBe('ConnectionRow')
  return row
}

/** The badges at the end of a row's head, after the name. */
function headBadges(row: HTMLElement): (string | null)[] {
  return [...row.querySelectorAll('.glim-connection-head [data-glim="Badge"]')].map((b) => b.textContent)
}

/** The badges in the line under a row's name. */
function stateBadges(row: HTMLElement): (string | null)[] {
  return [...row.querySelectorAll('.glim-connection-about [data-glim="Badge"]')].map((b) => b.textContent)
}

const noFortress: FortressInfo = { joined: false, phrase: false, device: 'nas', defaultDevice: 'nas', passwordSet: true, members: [], permissions: [], removed: [], removedHere: false, phraseChanged: false, steppedOut: false }

beforeEach(() => {
  for (const fn of [connect, relay, makePhrase, joinGroup, approveMember, revealPhrase, fortress, removeMember, instances]) fn.mockReset()
  instances.mockResolvedValue([])
  relay.mockResolvedValue(relayConfig)
  fortress.mockResolvedValue(noFortress)
})
afterEach(() => {
  reauthClient.reauth.cancel()
  cleanup()
  vi.unstubAllGlobals()
})

describe('the Pairing tile', () => {
  it('shows the twelve words it made, with the code for a phone', async () => {
    connect.mockResolvedValue(outside)
    makePhrase.mockResolvedValue({
      phrase: WORDS,
      code: WORDS,
      info: { ...outside, active: true, fingerprint: 'aaaa bbbb cccc dddd' },
    })
    render(<PairingPage />)
    fireEvent.click(await screen.findByRole('button', { name: /make a phrase/i }))

    const words = await screen.findByRole('list', { name: 'The twelve words' })
    expect(words.textContent).toContain('orbit')
    expect(words.textContent).toContain('yellow')
    expect(screen.getByText(/scan the code/i)).toBeTruthy()
    expect(screen.getByText('Now, on the other instance')).toBeTruthy()
  })

  it('tells, until there is a phrase, that making one connects to the relay set below', async () => {
    connect.mockResolvedValue(outside)
    makePhrase.mockResolvedValue({ phrase: WORDS, code: WORDS, info: { ...outside, active: true } })
    render(<PairingPage />)
    const note = 'Once you make or enter a phrase, this instance starts talking to the relay set below.'
    expect(await screen.findByText(note)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /make a phrase/i }))
    await screen.findByRole('list', { name: 'The twelve words' })
    expect(screen.queryByText(note)).toBeNull()
  })

  it('names a mistyped word before anything is sent, and pairs with twelve good ones', async () => {
    connect.mockResolvedValue(outside)
    joinGroup.mockResolvedValue({ ...outside, active: true })
    render(<PairingPage />)
    fireEvent.click(await screen.findByRole('button', { name: /enter phrase/i }))

    const field = screen.getByRole('textbox', { name: en['pairing.enterLabel'] })
    fireEvent.change(field, { target: { value: 'orbit wagon lemmon ' } })
    expect(screen.getByRole('alert').textContent).toContain('Word 3 ("lemmon")')
    expect((screen.getByRole('button', { name: 'Pair' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(field, { target: { value: WORDS.split(' ').map((w, i) => `${i + 1}. ${w}`).join('\n') } })
    const pairButton = screen.getByRole('button', { name: 'Pair' }) as HTMLButtonElement
    expect(pairButton.disabled).toBe(false)
    fireEvent.click(pairButton)
    await waitFor(() => expect(joinGroup).toHaveBeenCalledWith(WORDS))
  })

  it('says why the engine refused the words', async () => {
    connect.mockResolvedValue(outside)
    joinGroup.mockRejectedValue(new ApiError('seedphrase: checksum', 400, 'checksum'))
    render(<PairingPage />)
    fireEvent.click(await screen.findByRole('button', { name: /enter phrase/i }))
    fireEvent.change(screen.getByRole('textbox', { name: en['pairing.enterLabel'] }), { target: { value: WORDS } })
    fireEvent.click(screen.getByRole('button', { name: 'Pair' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/don't fit together/))
  })

  it('asks for the password before it shows the words again where the last sign-in is a while ago', async () => {
    connect.mockResolvedValue({ ...outside, active: true, joinedAgo: 600, memberSeen: true })
    revealPhrase
      .mockRejectedValueOnce(Object.assign(new ApiError('signInAgain', 403, 'signInAgain'), { askPassword: true }))
      .mockResolvedValue({ phrase: WORDS, code: WORDS })
    const confirmed: unknown[] = []
    vi.stubGlobal('fetch', async (_: string, init: RequestInit = {}) => {
      confirmed.push(JSON.parse(String(init.body)))
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    render(<WithQuestion />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show phrase' }))

    const dialog = await screen.findByRole('dialog', { name: 'Your password, please' })
    expect(screen.queryByRole('list', { name: 'The twelve words' })).toBeNull()
    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'secret' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('list', { name: 'The twelve words' })).toBeTruthy()
    expect(confirmed).toEqual([{ password: 'secret' }])
    expect(revealPhrase).toHaveBeenCalledTimes(2)

    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Close' })[0])
    fireEvent.click(await screen.findByRole('button', { name: 'Show phrase' }))
    await waitFor(() => expect(revealPhrase).toHaveBeenCalledTimes(3))
  })

  it('stays silent when the password question is cancelled', async () => {
    connect.mockResolvedValue({ ...outside, active: true, joinedAgo: 600, memberSeen: true })
    revealPhrase.mockRejectedValue(Object.assign(new ApiError('signInAgain', 403, 'signInAgain'), { askPassword: true }))
    render(<WithQuestion />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show phrase' }))
    const dialog = await screen.findByRole('dialog', { name: 'Your password, please' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect((screen.getByRole('button', { name: 'Show phrase' }) as HTMLButtonElement).disabled).toBe(false))
    expect(document.querySelector('.glim-shake')).toBeNull()
  })

  it('shows the words again at once after a recent sign-in', async () => {
    connect.mockResolvedValue({ ...outside, active: true, joinedAgo: 600, memberSeen: true })
    revealPhrase.mockResolvedValue({ phrase: WORDS, code: WORDS })
    render(<WithQuestion />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show phrase' }))
    expect(await screen.findByRole('list', { name: 'The twelve words' })).toBeTruthy()
    expect(screen.queryByLabelText('Password')).toBeNull()
  })

  it('lists an instance waiting for approval with its key and approves it', async () => {
    connect.mockResolvedValue({
      ...outside,
      active: true,
      joinedAgo: 30,
      members: [{ id: 'b'.repeat(40), name: 'Laptop', deployment: 'desktop', approved: false, reached: true }],
      pending: [{ id: 'b'.repeat(40), name: 'Laptop', fingerprint: '1a2b 3c4d 5e6f 7a8b' }],
    })
    approveMember.mockResolvedValue(undefined)
    render(<PairingPage />)
    const section = await screen.findByRole('region', { name: en['pairing.pendingTitle'] })
    const row = within(section).getByRole('group', { name: 'Laptop' })
    expect(row.getAttribute('data-glim')).toBe('ConnectionRow')
    expect(headBadges(row)).toEqual([])
    expect(stateBadges(row)).toEqual([en['instances.kind.desktop']])
    expect(row.querySelector('.glim-connection-about')!.textContent).toContain('Key 1a2b 3c4d 5e6f 7a8b')
    const actions = row.querySelector('.glim-connection-foot > .glim-connection-actions')!
    expect([...actions.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Refuse', 'Approve'])
    fireEvent.click(within(row).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(approveMember).toHaveBeenCalledWith('b'.repeat(40)))
  })
  it('puts after each other instance name its route in the words and colours of the relay card, and nothing else', async () => {
    connect.mockResolvedValue({
      ...outside,
      active: true,
      joinedAgo: 30,
      members: [
        { id: 'd'.repeat(40), name: 'Tower', deployment: 'container', approved: true, reached: true, route: 'lan' },
        { id: 'e'.repeat(40), name: 'Cabin', deployment: 'desktop', approved: true, reached: true, route: 'yggdrasil' },
        { id: 'f'.repeat(40), name: 'Pocket', deployment: 'phone', approved: true, reached: true, route: 'relay' },
      ],
      pending: [],
    })
    render(<PairingPage />)
    await screen.findByText('Tower')
    const heads = ['Tower', 'Cabin', 'Pocket'].map((name) => {
      const head = instanceRow(name).querySelector('.glim-connection-head')!
      expect(head.firstElementChild!.textContent).toBe(name)
      return headBadges(instanceRow(name))
    })
    const card = relayViaBadges(RELAY_ROUTES, relayText((key) => en[key]))
    expect(heads).toEqual(card.map((via) => [via.word]))
    const tones = ['Tower', 'Cabin', 'Pocket'].map((name) => instanceRow(name).querySelector('.glim-connection-head [data-glim="Badge"]')!.classList)
    expect(tones.map((classes, i) => classes.contains(`glim-badge--${card[i].tone}`))).toEqual([true, true, true])
  })
  it('names on the relay card each way the paired instances take', async () => {
    connect.mockResolvedValue({
      ...outside,
      active: true,
      joinedAgo: 30,
      members: [
        { id: 'd'.repeat(40), name: 'Tower', deployment: 'container', approved: true, reached: true, route: 'relay' },
        { id: 'e'.repeat(40), name: 'Cabin', deployment: 'desktop', approved: true, reached: true, route: 'relay' },
      ],
      pending: [],
    })
    render(<PairingPage />)
    await screen.findByText('Tower')
    expect([...document.querySelectorAll('[data-relay="via"]')].map((b) => b.textContent)).toEqual([en['pairing.routeRelay']])
  })
  it('names the route as the way the files go via', () => {
    expect([en['pairing.routeYggdrasil'], en['pairing.routeRelay']]).toEqual(['Direct via Yggdrasil', 'Via the relay'])
    expect([de['pairing.routeYggdrasil'], de['pairing.routeRelay']]).toEqual(['Direkt via Yggdrasil', 'Via Relay'])
  })
  it('draws every instance of the group as a connection row with the glyph of its kind on its tile and its kind first under the name', async () => {
    connect.mockResolvedValue({
      ...outside,
      active: true,
      joinedAgo: 30,
      name: 'Desk',
      deployment: 'desktop',
      members: [{ id: 'd'.repeat(40), name: 'Tower', deployment: 'container', approved: true, reached: true, route: 'lan' }],
      away: [{ id: 'a'.repeat(40), name: 'Attic', deployment: 'server', lastSeen: 1 }],
      pending: [],
    })
    render(<PairingPage />)
    await screen.findByText('Tower')
    for (const [name, kind] of [['Desk', 'desktop'], ['Tower', 'container'], ['Attic', 'server']] as const) {
      const row = instanceRow(name)
      expect(row.querySelector(`.glim-connection-tile [data-glim="KindGlyph"][data-kind="${kind}"] svg`)).toBeTruthy()
      expect(row.querySelector('.glim-connection-tile .al-logo-rings')).toBeNull()
      expect(stateBadges(row)[0]).toBe(en[`instances.kind.${kind}`])
    }
  })
  it('keeps the ArrowLoop logo on the tile of an instance that named no kind', async () => {
    connect.mockResolvedValue({
      ...outside,
      active: true,
      joinedAgo: 30,
      name: 'Desk',
      deployment: 'desktop',
      members: [{ id: 'd'.repeat(40), name: 'Tower', deployment: '', approved: true, reached: true, route: 'lan' }],
      pending: [],
    })
    render(<PairingPage />)
    await screen.findByText('Tower')
    expect(instanceRow('Tower').querySelector('.glim-connection-tile svg .al-logo-rings')).toBeTruthy()
  })
  it('marks this instance in the place of a route, and says nothing more of a paired one than its kind', async () => {
    connect.mockResolvedValue({
      ...outside,
      active: true,
      joinedAgo: 30,
      name: 'Desk',
      deployment: 'desktop',
      members: [{ id: 'd'.repeat(40), name: 'Tower', deployment: 'container', approved: true, reached: true, route: 'lan' }],
      pending: [],
    })
    render(<PairingPage />)
    await screen.findByText('Tower')

    const here = instanceRow('Desk')
    expect(headBadges(here)).toEqual([en['pairing.thisInstance']])
    expect(here.querySelector('.glim-connection-about')!.textContent).toBe(en['instances.kind.desktop'])
    expect(within(here).queryByRole('button')).toBeNull()

    const tower = instanceRow('Tower')
    expect(tower.querySelector('.glim-connection-about')!.textContent).toBe(en['instances.kind.container'])
    const foot = tower.querySelector('.glim-connection-foot')!
    expect(foot.lastElementChild!.classList.contains('glim-connection-actions')).toBe(true)
    expect(foot.lastElementChild!.lastElementChild!.textContent).toBe(en['pairing.remove'])
  })
  it('names this instance in the card that lists it with the others', async () => {
    connect.mockResolvedValue({ ...outside, name: 'Desk', deployment: 'desktop' })
    render(<PairingPage />)
    const field = await screen.findByRole('textbox', { name: en['pairing.nameLabel'] })
    expect(field.closest('.glim-panel')!.contains(instanceRow('Desk'))).toBe(true)
  })
  it('puts the stage of this instance after its kind while it is still alone', async () => {
    connect.mockResolvedValue({ ...outside, active: true, joinedAgo: 600, name: 'Desk', deployment: 'desktop', members: [], pending: [] })
    render(<PairingPage />)
    await screen.findByText(en['pairing.stateAlone'])
    const here = instanceRow('Desk')
    expect(headBadges(here)).toEqual([en['pairing.thisInstance']])
    expect(stateBadges(here)).toEqual([en['instances.kind.desktop'], en['pairing.stateAlone']])
  })
  it('gives a waiting, an unreached and an away instance its kind and then what is amiss, with no route', async () => {
    connect.mockResolvedValue({
      ...outside,
      active: true,
      joinedAgo: 30,
      members: [
        { id: 'b'.repeat(40), name: 'Laptop', deployment: 'desktop', approved: false, reached: true },
        { id: 'c'.repeat(40), name: 'Pocket', deployment: 'phone', approved: false, reached: false },
      ],
      away: [{ id: 'a'.repeat(40), name: 'Attic', deployment: 'server', lastSeen: 1 }],
      pending: [],
    })
    render(<PairingPage />)
    await screen.findByText('Laptop')
    expect(stateBadges(instanceRow('Laptop'))).toEqual([en['instances.kind.desktop'], en['pairing.pendingTitle']])
    expect(stateBadges(instanceRow('Pocket'))).toEqual([en['instances.kind.phone'], en['pairing.notReached']])
    expect(stateBadges(instanceRow('Attic'))).toEqual([en['instances.kind.server'], en['pairing.notReachable']])
    for (const name of ['Laptop', 'Pocket', 'Attic']) expect(headBadges(instanceRow(name))).toEqual([])
  })
  it('says an instance the relay lists but no call came from is not reached yet, and points at the clocks', async () => {
    connect.mockResolvedValue({
      ...outside,
      active: true,
      joinedAgo: 30,
      members: [{ id: 'c'.repeat(40), name: 'Pocket', deployment: 'phone', approved: false, reached: false }],
      pending: [],
    })
    render(<PairingPage />)
    expect(await screen.findByText('Not reached yet')).toBeTruthy()
    expect(screen.getByText(/clock/i)).toBeTruthy()
    expect(screen.queryByText('Waiting for approval')).toBeNull()
  })

  it('lists the devices that did not follow into the fortress by name and kind, and takes one out', async () => {
    connect.mockResolvedValue({
      ...outside,
      active: true,
      memberSeen: true,
      behind: [{ id: 'c'.repeat(40), name: 'Old laptop', deployment: 'desktop' }],
    })
    removeMember.mockResolvedValue(undefined)
    render(<PairingPage />)
    const section = await screen.findByRole('region', { name: en['pairing.behindTitle'] })
    const row = within(section).getByRole('group', { name: 'Old laptop' })
    expect(headBadges(row)).toEqual([])
    expect(stateBadges(row)).toEqual([en['instances.kind.desktop']])
    fireEvent.click(within(section).getByRole('button', { name: en['pairing.remove'] }))
    expect(removeMember).not.toHaveBeenCalled()
    fireEvent.click(within(section).getByRole('button', { name: /^Really / }))
    await waitFor(() => expect(removeMember).toHaveBeenCalledWith('c'.repeat(40)))
  })

  it('draws the three steps as numbered cards, each with its picture', async () => {
    connect.mockResolvedValue(outside)
    const { container } = render(<PairingPage />)
    const steps = await screen.findByRole('region', { name: en['pairing.howTitle'] })
    expect(within(steps).getAllByRole('heading').map((h) => h.closest('[data-step-head]')?.textContent)).toEqual([
      `1${en['pairing.step1Title']}`,
      `2${en['pairing.step2Title']}`,
      `3${en['pairing.step3Title']}`,
    ])
    expect(container.querySelectorAll('svg.al-scene-pic')).toHaveLength(3)
  })

  it('gives a step the room its number and its title need on one line', async () => {
    connect.mockResolvedValue(outside)
    const wide = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.dataset.glim === 'Badge' ? 100 : 0
    })
    render(<PairingPage />)
    const steps = await screen.findByRole('region', { name: en['pairing.howTitle'] })
    expect((steps.firstElementChild as HTMLElement).style.getPropertyValue('--step-min')).toBe(`${2 * 100 + 3.25 * 16}px`)
    wide.mockRestore()
  })

  it('leaves the sidebar switch for Instances to the Instances tile', async () => {
    connect.mockResolvedValue(outside)
    render(<PairingPage />)
    await screen.findByRole('button', { name: /make a phrase/i })
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('draws the relay route the owner picked, with its picture', async () => {
    connect.mockResolvedValue({ ...outside, active: true, joinedAgo: 600, memberSeen: true })
    relay.mockResolvedValue({ ...relayConfig, connected: true })
    render(<PairingPage />)
    expect(await screen.findByRole('img', { name: en['relay.picRelay'] })).toBeTruthy()
    expect(document.querySelector('[data-relay="state"]')!.textContent).toBe(en['relay.connected'])
  })

  it('reads the group again when the event stream says it changed, and not on a timer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      connect.mockResolvedValue({ ...outside, active: true, joinedAgo: 600, memberSeen: true })
      render(<PairingPage />)
      await waitFor(() => expect(connect).toHaveBeenCalledTimes(1))
      vi.advanceTimersByTime(60_000)
      expect(connect).toHaveBeenCalledTimes(1)

      heard?.({ job: 'photos', phase: 'finished' })
      expect(connect).toHaveBeenCalledTimes(1)
      heard?.({ job: '', phase: 'group' })
      await waitFor(() => expect(connect).toHaveBeenCalledTimes(2))
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves the shared folders and the other instances to their own pages', async () => {
    connect.mockResolvedValue({ ...outside, active: true, joinedAgo: 600, memberSeen: true })
    render(<PairingPage />)
    await screen.findByRole('heading', { name: new RegExp(`^${en['relay.title']}`) })
    expect(screen.queryByText(en['shares.title'])).toBeNull()
    expect(instances).not.toHaveBeenCalled()
  })

  it('gives the fortress a card titled Fortress, as wide as the cards around it', async () => {
    connect.mockResolvedValue({ ...outside, active: true, joinedAgo: 600, memberSeen: true })
    render(<PairingPage />)
    const card = (await screen.findByText('Not in a fortress yet')).closest<HTMLElement>('.glim-panel')!
    expect(card.getAttribute('data-glim-title')).toBe(en['fortress.title'])
    expect(within(card).getByRole('button', { name: 'Join a fortress' })).toBeTruthy()
    const section = document.getElementById('fortress')!
    expect(section.getAttribute('data-new')).toBe('fortress-card')
    // jsdom lays nothing out, so the width rests on the card standing alone in
    // GlimStone's grid, whose auto-fit columns give a lone card the whole row.
    expect(card.parentElement?.classList.contains('glim-fortress-grid')).toBe(true)
    expect(card.parentElement?.children).toHaveLength(1)
    const tokens = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'tokens.css'), 'utf8')
    expect(tokens).toMatch(/\.glim-fortress-grid\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fit,/)
  })

  it('holds Show phrase and Change on the phrase card once this instance is in a fortress', async () => {
    connect.mockResolvedValue({ ...outside, active: true, joinedAgo: 600, memberSeen: true })
    fortress.mockResolvedValue({ ...noFortress, joined: true, phrase: true })
    render(<PairingPage />)
    const card = (await screen.findByRole('heading', { name: en['pairing.phraseTitle'] })).closest<HTMLElement>('.glim-panel')!
    expect(within(card).getByRole('button', { name: 'Show phrase' })).toBeTruthy()
    expect(within(card).getByRole('button', { name: 'Change' })).toBeTruthy()
    expect(within(card).queryByRole('button', { name: en['settings.open'] })).toBeNull()
    expect(screen.queryByText(en['pairing.searchingLead'])).toBeNull()
    const fortressCard = (await screen.findByRole('heading', { name: en['fortress.title'] })).closest<HTMLElement>('.glim-panel')!
    expect(within(fortressCard).queryByRole('button', { name: 'Show phrase' })).toBeNull()
    expect(within(fortressCard).getByRole('switch', { name: fortressText('en').showOthers })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Show phrase' })).toHaveLength(1)
  })

  it('draws no fortress where the engine cannot read one', async () => {
    connect.mockResolvedValue({ ...outside, active: true, joinedAgo: 600, memberSeen: true })
    fortress.mockRejectedValue(new Error('offline'))
    render(<PairingPage />)
    await screen.findByRole('heading', { name: new RegExp(`^${en['relay.title']}`) })
    expect(screen.queryByRole('heading', { name: en['fortress.title'] })).toBeNull()
  })

  it('reads the fortress again when the window gets the focus back', async () => {
    connect.mockResolvedValue(outside)
    render(<PairingPage />)
    await waitFor(() => expect(fortress).toHaveBeenCalledTimes(1))
    fireEvent.focus(window)
    await waitFor(() => expect(fortress).toHaveBeenCalledTimes(2))
  })
})
