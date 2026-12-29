// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AutoBackups, Settings } from '../../lib/api'

const latest = { name: 'arrowloop-auto-20261107-120000.json', bytes: 120, made: '2026-11-07T12:00:00Z' }
let state: AutoBackups
let ownPassword = false
let settings: Settings
const saveSettings = vi.fn((s: Settings) => Promise.resolve({ ...settings, ...s }))
const browse = vi.fn((path?: string) =>
  Promise.resolve(
    path === '/data'
      ? { path: '/data', parent: '', entries: [{ name: 'copies', path: '/data/copies' }] }
      : { path: '', parent: '', entries: [{ name: '/data', path: '/data' }] },
  ),
)

vi.mock('../../lib/api', async (actual) => ({
  ...(await actual<typeof import('../../lib/api')>()),
  api: {
    settings: () => Promise.resolve(settings),
    saveSettings: (s: Settings) => saveSettings(s),
    autoBackups: () => Promise.resolve(state),
    browse: (path?: string) => browse(path),
    key: () => Promise.resolve({ sealed: state.locked, readable: false, codes: 0, ownPassword }),
  },
}))
vi.mock('../../lib/toast', () => ({ useToast: () => () => {} }))

const { AutoBackupCard } = await import('./AutoBackupCard')

beforeEach(() => {
  settings = {}
  ownPassword = false
  state = { on: true, folder: '/config/backups', files: [latest], last: null, locked: false }
  saveSettings.mockClear()
  browse.mockClear()
})
afterEach(cleanup)

describe('the automatic backups card', () => {
  it('starts on, with a week of daily backups beside the settings', async () => {
    render(<AutoBackupCard hueIndex={0} />)
    const toggle = await screen.findByRole('switch', { name: 'Back up automatically' })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect((screen.getByRole('spinbutton', { name: 'Days between backups' }) as HTMLInputElement).value).toBe('1')
    expect((screen.getByRole('spinbutton', { name: 'Backups to keep' }) as HTMLInputElement).value).toBe('7')
    expect(screen.getByRole('group', { name: 'Time of day' }).textContent).toContain('03')
    expect((screen.getByRole('textbox', { name: 'Backup folder' }) as HTMLInputElement).placeholder).toBe(
      '/config/backups',
    )
  })

  it('gives every schedule setting its own tile, the label first and the field last', async () => {
    render(<AutoBackupCard hueIndex={0} />)
    const days = await screen.findByRole('spinbutton', { name: 'Days between backups' })
    const tiles = [...document.querySelectorAll<HTMLElement>('.glim-backup-tile')]
    expect(tiles.map((tile) => tile.firstElementChild?.firstChild?.textContent)).toEqual(['Interval', 'At', 'Keep'])
    expect(tiles[0].lastElementChild?.contains(days)).toBe(true)
    expect(tiles[1].lastElementChild?.contains(screen.getByRole('group', { name: 'Time of day' }))).toBe(true)
    expect(tiles[2].lastElementChild?.contains(screen.getByRole('spinbutton', { name: 'Backups to keep' }))).toBe(true)
  })

  it('counts the days inside the field and leaves the tiles without an explanation', async () => {
    settings = { autoBackup: { everyDays: 3 } }
    render(<AutoBackupCard hueIndex={0} />)
    await screen.findByRole('spinbutton', { name: 'Days between backups' })
    const tiles = [...document.querySelectorAll<HTMLElement>('.glim-backup-tile')]
    expect(tiles[0].querySelector('.glim-num-unit')?.textContent).toBe('days')
    expect(tiles.flatMap((tile) => [...tile.querySelectorAll('.glim-backup-tile-label button')])).toEqual([])
  })

  it('saves the switch when it is turned off', async () => {
    render(<AutoBackupCard hueIndex={0} />)
    const toggle = await screen.findByRole('switch', { name: 'Back up automatically' })
    await act(async () => {
      fireEvent.click(toggle)
    })
    await waitFor(() => expect(saveSettings).toHaveBeenCalledWith({ autoBackup: { off: true } }), { timeout: 2000 })
    expect(screen.queryByRole('spinbutton', { name: 'Backups to keep' })).toBeNull()
  })

  it('saves the time of day picked', async () => {
    settings = { autoBackup: { at: '22:30' } }
    render(<AutoBackupCard hueIndex={0} />)
    const field = await screen.findByRole('group', { name: 'Time of day' })
    await act(async () => {
      fireEvent.keyDown(within(field).getByRole('spinbutton', { name: 'Hours' }), { key: 'ArrowUp' })
    })
    await waitFor(() => expect(saveSettings).toHaveBeenCalledWith({ autoBackup: { at: '23:30' } }), { timeout: 2000 })
  })

  it('hides the time of day while the backups are off', async () => {
    settings = { autoBackup: { off: true } }
    render(<AutoBackupCard hueIndex={0} />)
    await screen.findByRole('switch', { name: 'Back up automatically' })
    expect(screen.queryByRole('group', { name: 'Time of day' })).toBeNull()
  })

  it('shows how long ago the latest backup was made', async () => {
    state = { ...state, files: [{ ...latest, made: new Date(Date.now() - 2 * 3600_000).toISOString() }] }
    render(<AutoBackupCard hueIndex={0} />)
    expect(await screen.findByText(/^Last backup 2 hours ago · next /)).toBeTruthy()
  })

  it('picks the folder in the folder picker', async () => {
    render(<AutoBackupCard hueIndex={0} />)
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Choose a folder' }))
    })
    const picker = await screen.findByRole('dialog', { name: 'Choose a folder' })
    await waitFor(() => expect(browse).toHaveBeenCalledWith('/config/backups'))
    await act(async () => {
      fireEvent.click(await within(picker).findByRole('button', { name: /\/data/ }))
    })
    await within(picker).findByText('copies')
    await act(async () => {
      fireEvent.click(within(picker).getByRole('button', { name: 'Use this folder' }))
    })
    await waitFor(() => expect(saveSettings).toHaveBeenCalledWith({ autoBackup: { folder: '/data' } }), { timeout: 2000 })
  })

  it('offers no restore, since Import settings puts a copy back', async () => {
    render(<AutoBackupCard hueIndex={0} />)
    await screen.findByText(/^Last backup/)
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull()
  })

  it('says so when there is no backup yet', async () => {
    state = { ...state, files: [] }
    render(<AutoBackupCard hueIndex={0} />)
    expect(await screen.findByText(/^No backup yet/)).toBeTruthy()
  })

  it('tells when the last backup failed', async () => {
    state = { ...state, last: { at: latest.made, error: 'the disk is full' } }
    render(<AutoBackupCard hueIndex={0} />)
    expect(await screen.findByText(/the disk is full/)).toBeTruthy()
  })

  it('names the sign-in card as the place to set a password while the targets stay out', async () => {
    render(<AutoBackupCard hueIndex={0} />)
    expect(await screen.findByText('Not encrypted')).toBeTruthy()
    const line = document.querySelector('.glim-backup-guard-line')
    expect(line?.textContent).toBe('Set a password on the “Sign-in” card, and your targets go into the backups too.')
  })

  it('names the password card in an app without a sign-in', async () => {
    ownPassword = true
    render(<AutoBackupCard hueIndex={0} />)
    await screen.findByText('Not encrypted')
    await waitFor(() =>
      expect(document.querySelector('.glim-backup-guard-line')?.textContent).toBe('Set a password on the “Password” card, and your targets go into the backups too.'),
    )
  })

  it('says beside Export that the tokens can be read, while no password is set', async () => {
    render(<AutoBackupCard hueIndex={0} />)
    expect(await screen.findByText(/the tokens of your notifications can be read/)).toBeTruthy()
    cleanup()

    state = { ...state, locked: true }
    render(<AutoBackupCard hueIndex={0} />)
    await screen.findByText('Encrypted with your password')
    expect(screen.queryByText(/the tokens of your notifications can be read/)).toBeNull()
  })

  it('says the backups are locked with the password of the app', async () => {
    state = { ...state, locked: true }
    render(<AutoBackupCard hueIndex={0} />)
    expect(await screen.findByText('Encrypted with your password')).toBeTruthy()
    expect(document.querySelector('input[type="password"]')).toBeNull()
  })

  it('leaves the folder as it is when the folder picker is closed', async () => {
    render(<AutoBackupCard hueIndex={0} />)
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Choose a folder' }))
    })
    const picker = await screen.findByRole('dialog', { name: 'Choose a folder' })
    await act(async () => {
      fireEvent.click(within(picker).getByRole('button', { name: 'Cancel' }))
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(saveSettings).not.toHaveBeenCalled()
  })

  it('says under the field why the engine turned a folder down', async () => {
    saveSettings.mockImplementationOnce(() => Promise.reject(new Error('the backup folder /data cannot be written to')))
    render(<AutoBackupCard hueIndex={0} />)
    const field = await screen.findByRole('textbox', { name: 'Backup folder' })
    await act(async () => {
      fireEvent.change(field, { target: { value: '/data' } })
    })
    expect(await screen.findByText('the backup folder /data cannot be written to', {}, { timeout: 2000 })).toBeTruthy()

    await act(async () => {
      fireEvent.change(field, { target: { value: '/data/copies' } })
    })
    await waitFor(() => expect(screen.queryByText('the backup folder /data cannot be written to')).toBeNull(), { timeout: 2000 })
  })
})
