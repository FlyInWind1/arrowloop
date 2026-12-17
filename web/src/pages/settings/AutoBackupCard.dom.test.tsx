// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AutoBackups, Settings } from '../../lib/api'

const latest = { name: 'arrowloop-auto-20261107-120000.json', bytes: 120, made: '2026-11-07T12:00:00Z' }
let state: AutoBackups
let settings: Settings
const saveSettings = vi.fn((s: Settings) => Promise.resolve({ ...settings, ...s }))
const setBackupPassword = vi.fn((password: string) => Promise.resolve({ ...state, locked: password !== '' }))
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
    setBackupPassword: (password: string) => setBackupPassword(password),
    browse: (path?: string) => browse(path),
  },
}))
vi.mock('../../lib/toast', () => ({ useToast: () => () => {} }))

const { AutoBackupCard } = await import('./AutoBackupCard')

beforeEach(() => {
  settings = {}
  state = { on: true, folder: '/config/backups', files: [latest], last: null, locked: false }
  saveSettings.mockClear()
  setBackupPassword.mockClear()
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
    expect(await screen.findByText('2 hours ago')).toBeTruthy()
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
    await screen.findByText('Latest backup')
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull()
  })

  it('says so when there is no backup yet', async () => {
    state = { ...state, files: [] }
    render(<AutoBackupCard hueIndex={0} />)
    expect(await screen.findByText('None yet')).toBeTruthy()
  })

  it('tells when the last backup failed', async () => {
    state = { ...state, last: { at: latest.made, error: 'the disk is full' } }
    render(<AutoBackupCard hueIndex={0} />)
    expect(await screen.findByText(/the disk is full/)).toBeTruthy()
  })

  it('tells when the last backup was saved without the targets', async () => {
    state = { ...state, last: { at: latest.made, file: latest.name, targetsLeftOut: 'the password does not open' } }
    render(<AutoBackupCard hueIndex={0} />)
    expect(await screen.findByText('The last backup was saved without your targets: the password does not open.')).toBeTruthy()
  })

  it('saves a backup password and never shows it again', async () => {
    render(<AutoBackupCard hueIndex={0} />)
    const field = (await screen.findByLabelText('Backup password')) as HTMLInputElement
    expect(screen.queryByRole('button', { name: 'Remove password' })).toBeNull()
    fireEvent.change(field, { target: { value: 'open sesame' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save password' }))
    })
    expect(setBackupPassword).toHaveBeenCalledWith('open sesame')
    expect(saveSettings).not.toHaveBeenCalled()
    await waitFor(() => expect(field.value).toBe(''))
    expect(field.placeholder).toBe('A password is set')
    expect(screen.getByRole('button', { name: 'Remove password' })).toBeTruthy()
  })

  it('says the backups need the password to come back', async () => {
    render(<AutoBackupCard hueIndex={0} />)
    expect(await screen.findByLabelText(/only restores with this password/)).toBeTruthy()
  })

  it('removes the backup password', async () => {
    state = { ...state, locked: true }
    render(<AutoBackupCard hueIndex={0} />)
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Remove password' }))
    })
    expect(setBackupPassword).toHaveBeenCalledWith('')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove password' })).toBeNull())
  })

  it('offers to replace a password that is set', async () => {
    state = { ...state, locked: true }
    render(<AutoBackupCard hueIndex={0} />)
    const field = await screen.findByLabelText('Backup password')
    fireEvent.change(field, { target: { value: 'new sesame' } })
    expect(screen.queryByRole('button', { name: 'Save password' })).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Replace password' }))
    })
    expect(setBackupPassword).toHaveBeenCalledWith('new sesame')
  })

  it('keeps the field, the save and the removal on one row', async () => {
    state = { ...state, locked: true }
    render(<AutoBackupCard hueIndex={0} />)
    const field = await screen.findByLabelText('Backup password')
    const row = field.closest('.glim-backup-password')!
    expect(row).toBeTruthy()
    expect(within(row as HTMLElement).getByRole('button', { name: 'Replace password' })).toBeTruthy()
    expect(within(row as HTMLElement).getByRole('button', { name: 'Remove password' })).toBeTruthy()
  })

  it('keeps the reason a password was turned down under the field', async () => {
    setBackupPassword.mockImplementationOnce(() => Promise.reject(new Error('the engine is busy')))
    render(<AutoBackupCard hueIndex={0} />)
    const field = (await screen.findByLabelText('Backup password')) as HTMLInputElement
    fireEvent.change(field, { target: { value: 'open sesame' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save password' }))
    })
    expect(await screen.findByText('the engine is busy')).toBeTruthy()
    expect(field.value).toBe('open sesame')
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

  it('saves no empty password', async () => {
    render(<AutoBackupCard hueIndex={0} />)
    await screen.findByLabelText('Backup password')
    expect((screen.getByRole('button', { name: 'Save password' }) as HTMLButtonElement).disabled).toBe(true)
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
