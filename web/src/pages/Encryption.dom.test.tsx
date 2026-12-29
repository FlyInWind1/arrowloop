// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AppKey } from '../lib/appKey'

const CODES = ['AAAAA-BBBBB-CCCCC-DDDDD', 'EEEEE-FFFFF-GGGGG-HHHHH']
let key: AppKey
let ownPassword = false
const setAppPassword = vi.fn()
const newKeyCodes = vi.fn()
const downloaded = vi.fn()
vi.mock('../lib/api', async (actual) => ({
  ...(await actual<typeof import('../lib/api')>()),
  api: {
    hosts: () => Promise.resolve({ asks: false, allowed: [], waiting: [] }),
    capabilities: () => Promise.resolve({ window: ownPassword, security: !ownPassword, ownPassword, version: 'test' }),
    key: () => Promise.resolve(key),
    setAppPassword: (current: string, next: string) => setAppPassword(current, next),
    newKeyCodes: (current?: string) => newKeyCodes(current),
  },
}))
vi.mock('../lib/download', () => ({ download: (name: string, body: string) => downloaded(name, body) }))

import { ApiError } from '../lib/api'
import { en } from '../lib/i18n.data'
import { reauthClient } from '../lib/signIn'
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

let answers: Record<string, unknown>
const sent: { method: string; path: string; body: unknown }[] = []

beforeEach(() => {
  ownPassword = false
  key = { sealed: true, readable: false, codes: 0, ownPassword: false }
  setAppPassword.mockReset()
  newKeyCodes.mockReset()
  newKeyCodes.mockResolvedValue({ codes: CODES })
  downloaded.mockReset()
  sent.length = 0
  answers = {
    options: { open: false, owner: true, minPassword: 12, signedIn: true, passkeys: true, services: [] },
    me: { role: 'admin', via: 'password', owner: true, password: true, twoFactor: false, recoveryLeft: 0, fresh: true, askPassword: true },
    settings: { askPassword: true, signIn: true },
    roles: { roles: ['admin'], serviceRole: 'admin' },
  }
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = url.replace(/^.*\/api\/signin\/v1\//, '')
    if (init.method && init.method !== 'GET') sent.push({ method: init.method, path, body: JSON.parse(String(init.body ?? 'null')) })
    return new Response(JSON.stringify(answers[path] ?? {}), { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const row = (name: string) => document.querySelector<HTMLElement>(`[data-signin-row="${name}"]`)
const card = (name: string) => document.querySelector<HTMLElement>(`[data-signin-card="${name}"]`)
async function show(name: string) {
  render(
    <ToastProvider>
      <Security />
    </ToastProvider>,
  )
  await waitFor(() => expect(card(name)).not.toBeNull())
  return within(card(name)!)
}

describe('the encryption card', () => {
  it('shows new recovery codes once and saves them as a file', async () => {
    const encryption = await show('encryption')
    expect(encryption.getByText('Everything is encrypted')).toBeTruthy()
    expect(encryption.getByText('None yet')).toBeTruthy()
    fireEvent.click(encryption.getByRole('button', { name: 'Create codes' }))

    const dialog = await screen.findByRole('dialog')
    expect([...dialog.querySelectorAll('li')].map((li) => li.textContent)).toEqual(CODES)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Download' }))
    expect(downloaded).toHaveBeenCalledWith('arrowloop-codes.txt', CODES.join('\n') + '\n')
    expect(screen.queryByRole('dialog')).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('button', { name: "I've saved them" }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(encryption.getByText('Unused: 2')).toBeTruthy()
  })

  it('replaces codes that are still good only on a second press', async () => {
    key = { ...key, codes: 3 }
    const encryption = await show('encryption')
    expect(encryption.getByText('Unused: 3')).toBeTruthy()
    fireEvent.click(encryption.getByRole('button', { name: 'Make new ones' }))
    expect(newKeyCodes).not.toHaveBeenCalled()
    fireEvent.click(encryption.getByRole('button', { name: /^Really / }))
    await waitFor(() => expect(newKeyCodes).toHaveBeenCalled())
  })

  it('counts the codes that come with two-factor', async () => {
    answers['me/totp'] = { secret: 'ABCD', uri: 'otpauth://totp/ArrowLoop?secret=ABCD' }
    answers['me/totp/confirm'] = { codes: CODES }
    const encryption = await show('encryption')
    expect(encryption.getByText('None yet')).toBeTruthy()
    fireEvent.click(within(card('signIn')!).getByRole('button', { name: en['signin.tile.twoFactor.setupTitle'] }))
    const setup = await screen.findByRole('dialog')
    fireEvent.change(within(setup).getByLabelText(en['signin.tile.twoFactor.code']), { target: { value: '123456' } })
    key = { ...key, codes: CODES.length }
    fireEvent.click(within(setup).getByRole('button', { name: en['signin.tile.twoFactor.turnOn'] }))
    fireEvent.click(await screen.findByRole('button', { name: en['signin.tile.twoFactor.codesSaved'] }))
    await waitFor(() => expect(encryption.getByText('Unused: 2')).toBeTruthy())
  })

  it('keeps the codes out of the two-factor row', async () => {
    key = { ...key, codes: 3 }
    answers.me = { ...(answers.me as object), twoFactor: true, recoveryLeft: 3 }
    const encryption = await show('encryption')
    expect(encryption.getByText('Unused: 3')).toBeTruthy()
    await waitFor(() => expect(row('twoFactor')).not.toBeNull())
    expect(within(row('twoFactor')!).getAllByRole('button').map((b) => b.textContent)).toEqual([en['signin.tile.twoFactor.turnOff']])
    expect(row('twoFactor')!.textContent).not.toContain('3')
  })

  it('offers no codes while there is no password', async () => {
    key = { ...key, sealed: false }
    answers.me = { role: 'admin', via: 'open', owner: true, password: false, twoFactor: false, recoveryLeft: 0, fresh: true }
    const encryption = await show('encryption')
    expect(encryption.getByText('Set a password and ArrowLoop encrypts everything it keeps.')).toBeTruthy()
    expect(encryption.queryByRole('button', { name: 'Create codes' })).toBeNull()
  })

  it('asks for one sign-in when a password from before has not locked anything yet', async () => {
    key = { ...key, sealed: false }
    const encryption = await show('encryption')
    expect(encryption.getByText('Sign out and in again once, and ArrowLoop encrypts everything with your password.')).toBeTruthy()
  })

  it('stands right under the sign-in card', async () => {
    await show('encryption')
    await waitFor(() => expect(card('signIn')).not.toBeNull())
    expect([...document.querySelectorAll('[data-signin-card]')].map((el) => el.getAttribute('data-signin-card')).slice(0, 2)).toEqual(['signIn', 'encryption'])
  })

  it('takes the password for new codes while the sign-in is off, and says when it is wrong', async () => {
    answers.me = { role: 'admin', via: 'noSignIn', owner: true, password: true, twoFactor: false, recoveryLeft: 0, fresh: false }
    answers.settings = { askPassword: true, signIn: false }
    newKeyCodes.mockRejectedValueOnce(new ApiError('wrong', 403, 'wrongPassword'))
    const encryption = await show('encryption')
    fireEvent.click(encryption.getByRole('button', { name: 'Create codes' }))
    expect(newKeyCodes).not.toHaveBeenCalled()
    const field = await encryption.findByLabelText('Current password')
    const send = (value: string) => {
      fireEvent.change(field, { target: { value } })
      fireEvent.click(encryption.getByRole('button', { name: 'Create codes' }))
    }
    send('guess')
    await waitFor(() => expect(field.getAttribute('aria-invalid')).toBe('true'))
    send('open sesame')
    await waitFor(() => expect(newKeyCodes).toHaveBeenLastCalledWith('open sesame'))
    expect(within(await screen.findByRole('dialog')).getByText(CODES[0]!)).toBeTruthy()
  })

  it('sends no password while somebody is signed in', async () => {
    const encryption = await show('encryption')
    fireEvent.click(encryption.getByRole('button', { name: 'Create codes' }))
    await waitFor(() => expect(newKeyCodes).toHaveBeenCalledWith(undefined))
  })

  it('makes no codes and stays silent when the password question is cancelled', async () => {
    newKeyCodes.mockRejectedValue(Object.assign(new ApiError('signInAgain', 403, 'signInAgain'), { askPassword: true }))
    const stop = reauthClient.reauth.subscribe(() => {})
    const encryption = await show('encryption')
    fireEvent.click(encryption.getByRole('button', { name: 'Create codes' }))
    await waitFor(() => expect(reauthClient.reauth.state().asking).toBe(true))
    await act(async () => reauthClient.reauth.cancel())
    stop()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.querySelector('.glim-toast')).toBeNull()
  })

  it('warns while the key can be read on this machine', async () => {
    key = { ...key, readable: true }
    const encryption = await show('encryption')
    expect(encryption.getByText('The key is not protected')).toBeTruthy()
  })
})

describe('the sign-in switch', () => {
  it('turns the sign-in off', async () => {
    const box = await show('signIn')
    const toggle = box.getByRole('switch', { name: 'Require sign-in' })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(toggle)
    await waitFor(() => expect(sent).toContainEqual({ method: 'PATCH', path: 'settings', body: { signIn: false } }))
  })

  it('leaves the password to be changed while the sign-in is off', async () => {
    answers.me = { role: 'admin', via: 'noSignIn', owner: true, password: true, twoFactor: false, recoveryLeft: 0, fresh: false }
    answers.settings = { askPassword: true, signIn: false }
    const box = await show('signIn')
    expect(box.getByRole('switch', { name: 'Require sign-in' }).getAttribute('aria-checked')).toBe('false')
    expect(within(row('password')!).getByRole('button', { name: 'Change' })).toBeTruthy()
    expect(row('twoFactor')).toBeNull()
    expect(card('tokens')).toBeNull()
  })

  it('stays away until there is a password', async () => {
    answers.me = { role: 'admin', via: 'open', owner: true, password: false, twoFactor: false, recoveryLeft: 0, fresh: true }
    const box = await show('signIn')
    expect(box.getByRole('button', { name: 'Set a password' })).toBeTruthy()
    expect(box.queryByRole('switch', { name: 'Require sign-in' })).toBeNull()
  })
})

describe('the password of an app without a sign-in', () => {
  beforeEach(() => {
    ownPassword = true
    key = { sealed: false, readable: false, codes: 0, ownPassword: true }
  })

  it('is typed twice the first time and locks everything', async () => {
    setAppPassword.mockResolvedValue({ ...key, sealed: true })
    const password = await show('password')
    fireEvent.click(password.getByRole('button', { name: 'Set a password' }))
    const fields = () => card('password')!.querySelectorAll('input')
    fireEvent.change(await password.findByLabelText('New password'), { target: { value: 'open sesame' } })
    expect(password.getByRole<HTMLButtonElement>('button', { name: 'Save password' }).disabled).toBe(true)
    fireEvent.change(fields()[1], { target: { value: 'open sesame' } })
    fireEvent.click(password.getByRole('button', { name: 'Save password' }))
    await waitFor(() => expect(setAppPassword).toHaveBeenCalledWith('', 'open sesame'))
    expect(await within(card('encryption')!).findByText('Everything is encrypted')).toBeTruthy()
  })

  it('is removed with the current one, and says when that is wrong', async () => {
    key = { ...key, sealed: true }
    setAppPassword.mockRejectedValueOnce(new ApiError('wrong', 403, 'wrongPassword'))
    setAppPassword.mockResolvedValueOnce({ ...key, sealed: false })
    const password = await show('password')
    fireEvent.click(password.getByRole('button', { name: 'Remove password' }))
    const send = async (value: string) => {
      fireEvent.change(await password.findByLabelText('Current password'), { target: { value } })
      fireEvent.click(password.getByRole('button', { name: 'Remove password' }))
    }
    await send('guess')
    expect(await password.findByText("The current password isn't right")).toBeTruthy()
    await send('open sesame')
    await waitFor(() => expect(setAppPassword).toHaveBeenLastCalledWith('open sesame', ''))
    expect(await password.findByText('No password yet')).toBeTruthy()
  })

  it('is asked for before new recovery codes', async () => {
    key = { ...key, sealed: true }
    const encryption = await show('encryption')
    fireEvent.click(encryption.getByRole('button', { name: 'Create codes' }))
    fireEvent.change(await encryption.findByLabelText('Current password'), { target: { value: 'open sesame' } })
    fireEvent.click(encryption.getByRole('button', { name: 'Create codes' }))
    await waitFor(() => expect(newKeyCodes).toHaveBeenCalledWith('open sesame'))
    expect(within(await screen.findByRole('dialog')).getByText(CODES[0]!)).toBeTruthy()
  })
})
