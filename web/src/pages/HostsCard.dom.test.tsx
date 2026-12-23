// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { HostNames } from '../lib/api'

let names: HostNames
const hosts = vi.fn(() => Promise.resolve(names))
const allowHost = vi.fn((host: string) => Promise.resolve((names = { ...names, allowed: [...names.allowed, host] })))
const dropHost = vi.fn((host: string) => Promise.resolve((names = { ...names, allowed: names.allowed.filter((h) => h !== host) })))

vi.mock('../lib/api', async (actual) => ({
  ...(await actual<typeof import('../lib/api')>()),
  api: { hosts: () => hosts(), allowHost: (h: string) => allowHost(h), dropHost: (h: string) => dropHost(h) },
}))

import { ApiError } from '../lib/api'
import { HostsCard } from './HostsCard'

beforeEach(() => {
  names = { asks: true, allowed: ['files.example.com'], waiting: [] }
  vi.clearAllMocks()
})
afterEach(cleanup)

const field = () => screen.getByRole('textbox', { name: 'Host name' })
const type = (value: string) => fireEvent.change(field(), { target: { value } })

describe('the card with the allowed names', () => {
  it('adds a name typed by hand', async () => {
    render(<HostsCard hueIndex={0} />)
    expect(await screen.findByText('files.example.com')).toBeTruthy()
    type('sync.example.org')
    fireEvent.submit(field().closest('form')!)
    expect(await screen.findByText('sync.example.org')).toBeTruthy()
    expect((field() as HTMLInputElement).value).toBe('')
  })

  it('says under the field why a name cannot be added', async () => {
    allowHost.mockImplementationOnce(() => Promise.reject(new ApiError('no', 400, 'hostWorksAnyway')))
    render(<HostsCard hueIndex={0} />)
    await screen.findByText('files.example.com')
    type('tower.local')
    fireEvent.submit(field().closest('form')!)
    expect(await screen.findByText('ArrowLoop opens under this name anyway.')).toBeTruthy()
    type('tower.locals')
    expect(screen.queryByText('ArrowLoop opens under this name anyway.')).toBeNull()
  })

  it('removes a name on the second press alone', async () => {
    render(<HostsCard hueIndex={0} />)
    fireEvent.click(await screen.findByRole('button', { name: /Remove/ }))
    const ask = within(await screen.findByRole('dialog'))
    expect(ask.getByText('Remove files.example.com?')).toBeTruthy()
    fireEvent.click(ask.getByRole('button', { name: 'Remove' }))
    expect(dropHost).not.toHaveBeenCalled()
    fireEvent.click(ask.getByRole('button', { name: 'Really remove?' }))
    await waitFor(() => expect(dropHost).toHaveBeenCalledWith('files.example.com'))
    await waitFor(() => expect(screen.queryByText('files.example.com')).toBeNull())
  })

  it.each([
    ['stays while names are left on the list, though nobody is asked', { asks: false, allowed: ['files.example.com'], waiting: [] }, true],
    ['shows while a name can be refused, though none is allowed', { asks: true, allowed: [], waiting: [] }, true],
    ['stays away with a password and an empty list', { asks: false, allowed: [], waiting: [] }, false],
  ])('%s', async (_, state, shown) => {
    names = state
    const { container } = render(<HostsCard hueIndex={0} />)
    await waitFor(() => expect(hosts).toHaveBeenCalled())
    await waitFor(() => expect(container.querySelector('[data-testid="allowed-hosts"]') !== null).toBe(shown))
  })
})
