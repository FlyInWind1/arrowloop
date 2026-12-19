// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Remote, Volume } from '../lib/api'
import { ToastProvider } from '../lib/toast'

const target = (name: string): Remote => ({
  name,
  type: 'webdav',
  settings: [{ key: 'url', value: `https://${name}.example/`, secret: false }],
})

const checked = vi.fn((name: string) =>
  Promise.resolve(
    name === 'home'
      ? { ok: true }
      : name === 'nas'
        ? { ok: false, unchecked: true, reason: 'the VPN is off until a run of its job needs it' }
        : name === 'cellar'
          ? { ok: true, relayOnly: 'limit' }
          : { ok: false, reason: 'dial tcp 10.0.0.9:443: connect: connection refused', failure: { code: 'unreachable' } },
  ),
)
const connected = vi.fn((_name: string) => {})
const volumes = vi.fn(() => Promise.resolve({ volumes: [] as Volume[], registering: true, letters: true }))
const deleteRemote = vi.fn((name: string) => Promise.resolve({ deleted: name }))
const forgetVolume = vi.fn((id: string) => Promise.resolve({ forgotten: id }))

vi.mock('../lib/api', () => ({
  api: {
    remotes: () =>
      Promise.resolve({
        remotes: [
          target('home'),
          target('away'),
          target('nas'),
          { name: 'cellar', type: 'arrowloop-peer', settings: [{ key: 'member', value: 'c0ffee', secret: false }] },
          { name: 'here', type: 'alias', settings: [{ key: 'remote', value: 'D:/Backups', secret: false }] },
        ],
        backends: [],
        providers: [],
        unlisted: [],
      }),
    volumes: () => volumes(),
    checkRemote: (name: string, connect?: boolean) => {
      if (connect) connected(name)
      return checked(name)
    },
    aboutRemote: () => Promise.resolve({ supported: false }),
    deleteRemote: (name: string) => deleteRemote(name),
    forgetVolume: (id: string) => forgetVolume(id),
  },
}))

const { Targets } = await import('./Targets')

beforeEach(() => {
  volumes.mockReset()
  volumes.mockImplementation(() => Promise.resolve({ volumes: [] as Volume[], registering: true, letters: true }))
  deleteRemote.mockReset()
  deleteRemote.mockImplementation((name: string) => Promise.resolve({ deleted: name }))
})
afterEach(cleanup)

function show() {
  render(
    <ToastProvider>
      <Targets />
    </ToastProvider>,
  )
}

async function deleteFirst() {
  await screen.findByText('home')
  fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0])
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete it' }))
  fireEvent.click(screen.getByRole('button', { name: /^Really / }))
}

describe('Targets', () => {
  it('says whether each target is connected without being asked', async () => {
    show()

    expect(await screen.findByText('Connected')).toBeTruthy()
    expect(await screen.findByText('Not connected')).toBeTruthy()
    expect(checked).toHaveBeenCalledWith('home')
    expect(checked).toHaveBeenCalledWith('away')
  })

  it('leaves a folder on this device without a connection to report', async () => {
    show()

    await screen.findByText('here')
    await screen.findByText('Not connected')
    expect(checked).not.toHaveBeenCalledWith('here')
    expect(screen.getAllByText(/^(Connected|Not connected)$/)).toHaveLength(2)
  })

  it('shows each target as a connection row', async () => {
    show()

    const row = await screen.findByRole('group', { name: 'home' })
    expect(row.getAttribute('data-glim')).toBe('ConnectionRow')
    expect(within(row).getByRole('button', { name: 'Test connection' })).toBeTruthy()
  })

  it('says an automatic test that failed in a badge and leaves the button still', async () => {
    show()

    const ok = within(await screen.findByRole('group', { name: 'home' })).getByRole('button', { name: 'Test connection' })
    await waitFor(() => expect(ok.className).toContain('glim-btn--ok'))
    const away = await screen.findByRole('group', { name: 'away' })
    await within(away).findByText('Not connected')
    const fail = within(away).getByRole('button', { name: 'Test connection' })
    expect(fail.className).not.toContain('glim-btn--danger')
    expect(fail.className).not.toContain('glim-shake')
    expect(screen.queryByText('dial tcp', { exact: false })).toBeNull()
    expect(within(away).getByText('The server could not be reached.')).toBeTruthy()
  })

  it('answers a test somebody pressed on the button itself', async () => {
    show()
    const away = await screen.findByRole('group', { name: 'away' })
    await within(away).findByText('Not connected')
    checked.mockClear()
    fireEvent.click(within(away).getByRole('button', { name: 'Test connection' }))
    await waitFor(() => expect(checked).toHaveBeenCalledWith('away'))
    const fail = within(away).getByRole('button', { name: 'Test connection' })
    await waitFor(() => expect(fail.className).toContain('glim-btn--danger'))
    expect(fail.className).toContain('glim-shake')
  })

  it('says a target behind a VPN that is off goes through it rather than calling it not connected', async () => {
    show()
    const nas = await screen.findByRole('group', { name: 'nas' })
    expect(await within(nas).findByText('Through the VPN, checked when a job runs')).toBeTruthy()
    expect(within(nas).queryByText('Not connected')).toBeNull()
  })

  it('says a paired device whose files find no route is reachable only through the relay, and why', async () => {
    show()
    const cellar = await screen.findByRole('group', { name: 'cellar' })
    expect(await within(cellar).findByText('Only through the relay')).toBeTruthy()
    expect(within(cellar).getByText(/daily limit is used up/)).toBeTruthy()
    expect(within(cellar).queryByText('Connected')).toBeNull()
  })

  it('brings the VPN up for a test somebody pressed', async () => {
    show()
    const nas = await screen.findByRole('group', { name: 'nas' })
    await within(nas).findByText('Through the VPN, checked when a job runs')
    expect(connected).not.toHaveBeenCalled()
    fireEvent.click(within(nas).getByRole('button', { name: 'Test connection' }))
    await waitFor(() => expect(connected).toHaveBeenCalledWith('nas'))
  })

  it('drops the unreachable banner once both lists load again', async () => {
    volumes.mockImplementationOnce(() => Promise.reject(new Error('Failed to fetch')))
    show()
    await screen.findByText('Cannot reach the engine')

    await deleteFirst()
    await waitFor(() => expect(screen.queryByText('Cannot reach the engine')).toBeNull())
  })

  it('says why a target could not be deleted', async () => {
    deleteRemote.mockImplementationOnce(() => Promise.reject(new Error('no remote called "home"')))
    show()
    await deleteFirst()
    expect(await screen.findByText('no remote called "home"')).toBeTruthy()
  })

  it('keeps the reason a target was not deleted on its row', async () => {
    deleteRemote.mockImplementationOnce(() => Promise.reject(new Error('set a password under Settings, Security first')))
    show()
    await deleteFirst()
    const row = await screen.findByRole('group', { name: 'home' })
    expect(await within(row).findByText('set a password under Settings, Security first')).toBeTruthy()
  })

  it('says why a drive could not be forgotten', async () => {
    const drive: Volume = { id: 'abc', label: 'Backup drive', mount: '/mnt/backup',attached: true, lastSeen: null, path: 'volume:abc' }
    volumes.mockImplementation(() => Promise.resolve({ volumes: [drive], registering: true, letters: true }))
    forgetVolume.mockImplementationOnce(() => Promise.reject(new Error('Failed to fetch')))
    show()
    await screen.findByText('Backup drive')
    const row = screen.getByText('Backup drive').closest('li') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete it' }))
    fireEvent.click(screen.getByRole('button', { name: /^Really / }))
    expect(await screen.findByText('Failed to fetch')).toBeTruthy()
  })

  it('opens a target being edited with its name ready to change', async () => {
    show()
    await screen.findByText('home')
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0])
    const name = (await screen.findByDisplayValue('home')) as HTMLInputElement
    expect(name.readOnly).toBe(false)
  })
})

describe('Drives', () => {
  const drive: Volume = { id: 'abc', label: 'Backup drive', mount: '/root/.config', attached: true, lastSeen: null, path: 'volume:abc' }

  it('offers no drive to register inside a container', async () => {
    volumes.mockImplementation(() => Promise.resolve({ volumes: [], registering: false, letters: false }))
    show()
    await screen.findByText('home')
    expect(screen.queryByRole('button', { name: /^Register a drive/ })).toBeNull()
    expect(screen.queryByText('Drives')).toBeNull()
  })

  it('keeps a drive registered earlier in sight where no new one can be registered', async () => {
    volumes.mockImplementation(() => Promise.resolve({ volumes: [drive], registering: false, letters: false }))
    show()
    expect(await screen.findByText('Backup drive')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Register a drive/ })).toBeNull()
  })

  it('lists no drives card until a drive is registered', async () => {
    volumes.mockImplementation(() => Promise.resolve({ volumes: [], registering: true, letters: true }))
    show()
    expect(await screen.findByRole('button', { name: /^Register a drive/ })).toBeTruthy()
    expect(screen.queryByText('Drives')).toBeNull()
  })

  it('speaks of folders rather than letters where the system has none', async () => {
    volumes.mockImplementation(() => Promise.resolve({ volumes: [drive], registering: true, letters: false }))
    show()
    expect(await screen.findByLabelText(/wherever it is mounted/)).toBeTruthy()
    expect(screen.queryByLabelText(/letter/)).toBeNull()
  })

  it('offers to register a drive where drives go by letter', async () => {
    volumes.mockImplementation(() => Promise.resolve({ volumes: [drive], registering: true, letters: true }))
    show()
    expect(await screen.findByRole('button', { name: /^Register a drive/ })).toBeTruthy()
    expect(await screen.findByLabelText(/A drive letter is not an identity/)).toBeTruthy()
  })
})
