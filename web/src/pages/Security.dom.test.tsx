// @vitest-environment jsdom
// The Security tile is GlimStone's sign-in tile on the kit's sign-in. While
// ARROWLOOP_PASSWORD_HASH sets the password, its card says so in place of the
// controls the interface cannot use.
import { EMPTY_ART } from '@glimstone/core'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let fromEnv = false
let names = { asks: false, allowed: [] as string[], waiting: [] as string[] }
vi.mock('../lib/api', async (actual) => ({
  ...(await actual<typeof import('../lib/api')>()),
  api: {
    hosts: () => Promise.resolve(names),
    capabilities: () => Promise.resolve({ window: false, security: true, passwordFromEnv: fromEnv, version: 'test' }),
    key: () => Promise.reject(new Error('no key here')),
  },
}))

import { ToastProvider } from '../lib/toast'
import { Security } from './Security'

window.matchMedia ??= ((query: string) => ({
  matches: false,
  media: query,
  addEventListener() {},
  removeEventListener() {},
})) as unknown as typeof window.matchMedia
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

const SIGNED_IN = { role: 'admin', via: 'password', owner: true, password: true, twoFactor: false, recoveryLeft: 0, fresh: true, askPassword: true }
const ANSWERS: Record<string, unknown> = {
  options: { open: false, owner: true, minPassword: 12, signedIn: true, passkeys: true, services: [] },
  me: null,
  settings: { askPassword: true },
  roles: { roles: ['admin'], serviceRole: 'admin' },
  'methods/oidc': null,
}

beforeEach(() => {
  fromEnv = false
  names = { asks: false, allowed: [], waiting: [] }
  ANSWERS.me = SIGNED_IN
  ANSWERS['methods/oidc'] = { services: [] }
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.replace(/^.*\/api\/signin\/v1\//, '')
    return new Response(JSON.stringify(ANSWERS[path] ?? {}), { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function show() {
  render(
    <ToastProvider>
      <Security />
    </ToastProvider>,
  )
}

const card = (name: string) => document.querySelector<HTMLElement>(`[data-signin-card="${name}"]`)

describe('the Security tile', () => {
  it('lets the password be changed and removed where the interface sets it', async () => {
    show()
    await waitFor(() => expect(card('password')).not.toBeNull())
    const password = within(card('password')!)
    expect(await password.findByRole('button', { name: 'Change' })).toBeTruthy()
    expect(password.getByRole('button', { name: 'Remove password' })).toBeTruthy()
    expect(card('twoFactor')).not.toBeNull()
    expect(card('accounts')).toBeNull()
  })

  it('says where the password comes from while ARROWLOOP_PASSWORD_HASH sets it', async () => {
    fromEnv = true
    show()
    await waitFor(() => expect(card('password')).not.toBeNull())
    const password = card('password')!
    expect(password.textContent).toContain('Set through ARROWLOOP_PASSWORD_HASH.')
    expect(within(password).queryByRole('button')).toBeNull()
    await waitFor(() => expect(card('twoFactor')).not.toBeNull())
    expect(document.querySelectorAll('[data-signin-card="password"]')).toHaveLength(1)
  })

  it('keeps a greyed button on two-factor, passkeys and sessions until there is a password', async () => {
    ANSWERS.me = { role: 'admin', via: 'open', owner: true, password: false, twoFactor: false, recoveryLeft: 0, fresh: true }
    show()
    const waiting = { twoFactor: 'Set up', passkeys: 'Add a passkey', sessions: 'Sign out all others' }
    for (const [name, label] of Object.entries(waiting)) {
      await waitFor(() => expect(card(name)).not.toBeNull())
      const button = within(card(name)!).getByRole('button', { name: label })
      expect(button.hasAttribute('disabled')).toBe(true)
      expect(card(name)!.textContent).toContain("Ready once there's a password")
    }
    expect(await within(card('password')!).findByRole('button', { name: 'Set a password' })).toBeTruthy()
    expect(within(card('tokens')!).getByRole('button', { name: 'Create a token' })).toBeTruthy()
  })

  it('shows the house picture of a card that waits for a password', async () => {
    ANSWERS.me = { role: 'admin', via: 'open', owner: true, password: false, twoFactor: false, recoveryLeft: 0, fresh: true }
    show()
    const pictures = { twoFactor: 'signin-two-factor-waiting', passkeys: 'signin-passkeys-waiting', sessions: 'signin-sessions-waiting' } as const
    for (const [name, art] of Object.entries(pictures)) {
      await waitFor(() => expect(card(name)).not.toBeNull())
      expect(EMPTY_ART[art]).toContain(`id="${art}-`)
      expect(card(name)!.querySelector(`.glim-empty-art svg [id^="${art}-"]`)).not.toBeNull()
      expect(card(name)!.querySelector('.glim-empty-glyph')).toBeNull()
    }
  })

  it.each(['open', 'noSignIn'])('lists the allowed names while anyone comes in as %s', async (via) => {
    ANSWERS.me = { role: 'admin', via, owner: true, password: via === 'noSignIn', twoFactor: false, recoveryLeft: 0, fresh: true }
    names = { asks: true, allowed: ['files.example.com'], waiting: [] }
    show()
    expect(await screen.findByText('files.example.com')).toBeTruthy()
  })

  it("offers a new token the two scopes in ArrowLoop's own words", async () => {
    show()
    await waitFor(() => expect(card('tokens')).not.toBeNull())
    fireEvent.click(await within(card('tokens')!).findByRole('button', { name: 'Create a token' }))
    expect(await screen.findByText('Status and log')).toBeTruthy()
    expect(screen.getByText('Everything')).toBeTruthy()
  })

  it('offers no sign-in service, but keeps the card of one that is set up', async () => {
    show()
    await waitFor(() => expect(card('tokens')).not.toBeNull())
    expect(card('services')).toBeNull()

    cleanup()
    ANSWERS['methods/oidc'] = {
      services: [{ id: 's1', provider: 'pocketid', name: 'Pocket ID', issuer: 'https://id.example.com', on: true, tested: true, role: 'admin' }],
    }
    show()
    await waitFor(() => expect(card('services')?.textContent).toContain('Pocket ID'))
  })

  it('leaves the key to the settings backup, which carries it', async () => {
    show()
    await waitFor(() => expect(card('tokens')).not.toBeNull())
    expect(document.body.textContent).not.toContain('ARROWLOOP_APP_KEY')
  })
})
