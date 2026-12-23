// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { HostNames } from '../lib/api'

let names: HostNames
const hosts = vi.fn(() => Promise.resolve(names))
const without = (host: string) => names.waiting.filter((h) => h !== host)
const allowHost = vi.fn((host: string) => Promise.resolve((names = { ...names, allowed: [...names.allowed, host], waiting: without(host) })))
const dismissHost = vi.fn((host: string) => Promise.resolve((names = { ...names, waiting: without(host) })))

vi.mock('../lib/api', async (actual) => ({
  ...(await actual<typeof import('../lib/api')>()),
  api: { hosts: () => hosts(), allowHost: (h: string) => allowHost(h), dismissHost: (h: string) => dismissHost(h) },
}))

import { ToastProvider } from '../lib/toast'
import { HostNotices } from './HostNotices'

const show = () =>
  render(
    <ToastProvider>
      <HostNotices />
    </ToastProvider>,
  )
const LINE = 'Somebody opened ArrowLoop under the name files.example.com. Allow it only if the name is yours.'

beforeEach(() => {
  names = { asks: true, allowed: [], waiting: ['files.example.com'] }
  vi.clearAllMocks()
})
afterEach(cleanup)

describe('the notice for a refused host name', () => {
  it('allows the name with one click and goes away', async () => {
    show()
    expect(await screen.findByText(LINE)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }))
    await waitFor(() => expect(screen.queryByText(LINE)).toBeNull())
    expect(allowHost).toHaveBeenCalledWith('files.example.com')
    expect(await screen.findByText('ArrowLoop now opens under files.example.com.')).toBeTruthy()
  })

  it('goes away with its cross and allows nothing', async () => {
    show()
    await screen.findByText(LINE)
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }))
    await waitFor(() => expect(screen.queryByText(LINE)).toBeNull())
    expect(dismissHost).toHaveBeenCalledWith('files.example.com')
    expect(allowHost).not.toHaveBeenCalled()
  })

  it('shows up when somebody comes back to the page after trying the name', async () => {
    names = { ...names, waiting: [] }
    show()
    await waitFor(() => expect(hosts).toHaveBeenCalledTimes(1))
    expect(screen.queryByText(LINE)).toBeNull()
    names = { ...names, waiting: ['files.example.com'] }
    fireEvent(window, new Event('focus'))
    expect(await screen.findByText(LINE)).toBeTruthy()
  })

  it('stays away on an engine that asks for no names', async () => {
    hosts.mockImplementationOnce(() => Promise.reject(new Error('404')))
    const { container } = show()
    await waitFor(() => expect(hosts).toHaveBeenCalled())
    expect(container.querySelector('.glim-notice')).toBeNull()
  })
})
