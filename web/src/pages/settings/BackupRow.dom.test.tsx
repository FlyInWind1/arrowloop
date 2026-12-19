// @vitest-environment jsdom
// One Import button takes our own backup and the files of FolderSync and
// luckyBackup. The cases worth guarding: the other programs' files show what
// they add before anything is saved, our own backup still asks before it
// replaces everything, and the password that locks the key in it is asked
// for on the way out and on the way back.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const checkImport = vi.fn()
const applyImport = vi.fn()
const restoreConfig = vi.fn()
const backup = vi.fn()
vi.mock('../../lib/api', async (original) => ({
  ...(await original<typeof import('../../lib/api')>()),
  api: {
    checkImport: (file: unknown) => checkImport(file),
    applyImport: (file: unknown) => applyImport(file),
    restoreConfig: (doc: string, password: string) => restoreConfig(doc, password),
    backup: (password: string) => backup(password),
  },
}))

const picked = vi.fn()
const downloaded = vi.fn()
vi.mock('../../lib/download', async (original) => ({
  ...(await original<typeof import('../../lib/download')>()),
  pickFile: (accept: string) => picked(accept),
  download: (name: string, body: string) => downloaded(name, body),
}))

import { ApiError } from '../../lib/api'
import { en } from '../../lib/i18n'
import type { ImportPlan } from '../../lib/importPlan'
import { BackupRow } from './BackupRow'

const profile = { name: 'home.profile', text: '***** luckyBackup *****' }
const plan: ImportPlan = {
  source: 'luckyBackup',
  jobs: [{ name: 'Documents', left: '/home/reeve/Documents', right: 'nas:/backup', direction: 'leftToRight' }],
  targets: [{ name: 'nas', type: 'sftp', settings: { host: 'nas.lan' } }],
  fillIn: [{ subject: 'nas', what: 'password' }],
  skipped: [{ subject: 'Documents', what: 'ExecuteBeforeListItem: mount /mnt/backup' }],
}

beforeEach(() => {
  for (const f of [checkImport, applyImport, restoreConfig, backup, picked, downloaded]) f.mockReset()
})
afterEach(cleanup)

async function importFile() {
  render(<BackupRow />)
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(en['backup.import']) }))
  })
}

describe('the settings backup', () => {
  it('holds Export and Import side by side at the end of a row of its own', () => {
    render(<BackupRow />)
    const row = screen.getByTestId('backup-buttons')
    const names = Array.from(row.querySelectorAll('button')).map((b) => b.textContent)
    expect(names).toEqual([en['backup.export'], en['backup.import']])
    expect(row.className).toContain('flex-wrap')
    expect(document.querySelector('[data-glim-label]')?.getAttribute('data-glim-label')).toBe(en['backup.title'])
  })
})

describe('the one Import button', () => {
  it('offers the files of the other programs as well as our own', async () => {
    picked.mockResolvedValue(null)
    await importFile()
    const accept = picked.mock.calls[0][0] as string
    expect(accept).toContain('.json')
    expect(accept).toContain('.profile')
    expect(accept).toContain('.zip')
    expect(accept).toContain('.db')
    expect(screen.queryByText(en['backup.importOthers'])).toBeNull()
    expect(screen.getByLabelText(`${en['backup.hint']} ${en['backup.importOthers']}`)).toBeTruthy()
  })

  it('shows what a luckyBackup profile adds and saves only when asked', async () => {
    picked.mockResolvedValue(profile)
    checkImport.mockResolvedValue(plan)
    applyImport.mockResolvedValue(plan)
    await importFile()

    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('Import from luckyBackup')
    expect(dialog.textContent).toContain('Documents: /home/reeve/Documents → nas:/backup')
    expect(dialog.textContent).toContain('nas (sftp)')
    expect(dialog.textContent).toContain('nas: type the password again under Targets')
    expect(dialog.textContent).toContain('Documents: ExecuteBeforeListItem: mount /mnt/backup')
    expect(checkImport).toHaveBeenCalledWith(profile)
    expect(applyImport).not.toHaveBeenCalled()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${en['import.add']}$`) }))
    })
    await waitFor(() => expect(applyImport).toHaveBeenCalledWith(profile))
    expect(restoreConfig).not.toHaveBeenCalled()
  })

  it('adds nothing when the preview is cancelled', async () => {
    picked.mockResolvedValue(profile)
    checkImport.mockResolvedValue(plan)
    await importFile()
    await screen.findByRole('dialog')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(en['confirm.cancel']) }))
    })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(applyImport).not.toHaveBeenCalled()
  })

  it('still asks before an ArrowLoop backup replaces everything', async () => {
    const own = { name: 'arrowloop-2026-11-07.json', text: '{"jobs":[]}' }
    picked.mockResolvedValue(own)
    checkImport.mockResolvedValue({ source: 'ArrowLoop', jobs: [], targets: [], fillIn: [], skipped: [] })
    await importFile()

    const dialog = await screen.findByRole('dialog')
    // The window sets the question apart from what follows it.
    const [question, detail] = en['backup.confirm'].replace('{file}', own.name).split('? ')
    expect(within(dialog).getByText(`${question}?`)).toBeTruthy()
    expect(within(dialog).getByText(detail!)).toBeTruthy()
    expect(applyImport).not.toHaveBeenCalled()
    // Its key is in the clear, or it has none, so there is no password to ask.
    expect(within(dialog).queryByLabelText(en['backup.password'])).toBeNull()
  })

  it('says which files it takes when it cannot read one', async () => {
    picked.mockResolvedValue({ name: 'notes.txt', text: 'hello' })
    checkImport.mockRejectedValue(new ApiError('cannot read', 400, 'import-unknown'))
    await importFile()
    expect(await screen.findByText(en['import.unknown'])).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('sends a FolderSync database backup on as it was picked', async () => {
    const backup = { name: '2026-11-29_23-57 - foldersync.db.zip', text: '', data: 'UEsDBA==' }
    picked.mockResolvedValue(backup)
    checkImport.mockResolvedValue({ ...plan, source: 'FolderSync' })
    await importFile()
    await screen.findByRole('dialog')
    expect(checkImport).toHaveBeenCalledWith(backup)
  })

  it('asks for a FolderSync backup without a password', async () => {
    picked.mockResolvedValue({ name: 'foldersync.db.zip', text: '', data: 'UEsDBA==' })
    checkImport.mockRejectedValue(new ApiError('password', 400, 'import-encrypted'))
    await importFile()
    expect(await screen.findByText(en['import.encrypted'])).toBeTruthy()
  })

  it('says so when a file brings nothing to add, and still names what it left out', async () => {
    picked.mockResolvedValue(profile)
    checkImport.mockResolvedValue({ ...plan, jobs: [], targets: [], fillIn: [], skipped: [{ subject: 'Music', what: 'RemoteModule' }] })
    await importFile()
    expect(await screen.findByText(en['import.nothing'])).toBeTruthy()
    expect(screen.getByText('Music: RemoteModule')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

const ownLocked = { name: 'arrowloop-2026-12-05.json', text: '{"appKey": {"age": "YWdl"}, "jobs": []}' }

async function confirmImport() {
  const dialog = await screen.findByRole('dialog')
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(`^${en['backup.import']}$`) }))
  })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Really / }))
  })
}

describe('a backup locked with a password', () => {
  beforeEach(() => {
    picked.mockResolvedValue(ownLocked)
    checkImport.mockResolvedValue({ source: 'ArrowLoop', jobs: [], targets: [], fillIn: [], skipped: [] })
  })

  it('is put back with the password typed into the confirmation', async () => {
    restoreConfig.mockReturnValue(new Promise(() => {}))
    await importFile()
    const field = await screen.findByLabelText(en['backup.password'])
    fireEvent.change(field, { target: { value: 'open sesame' } })
    await confirmImport()
    expect(restoreConfig).toHaveBeenCalledWith(ownLocked.text, 'open sesame')
  })

  it('asks again after a wrong password, saying so', async () => {
    restoreConfig.mockRejectedValue(new ApiError('wrong', 400, 'backup-password'))
    await importFile()
    fireEvent.change(await screen.findByLabelText(en['backup.password']), { target: { value: 'guess' } })
    await confirmImport()
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText(en['backup.wrongPassword'])).toBeTruthy()
    expect(dialog.querySelector('input')?.value).toBe('')
  })
})

describe('the export', () => {
  async function openExport() {
    render(<BackupRow />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(en['backup.export']) }))
    })
    return screen.findByRole('dialog')
  }

  async function confirmExport(dialog: HTMLElement) {
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(`^${en['backup.export']}$`) }))
    })
  }

  it('asks its question and says under the password fields what goes into the file', async () => {
    const dialog = await openExport()
    expect(dialog.querySelector('.glim-modal-question')?.textContent).toBe(en['backup.exportAsk'])
    expect(dialog.querySelector('.glim-modal-text')).toBeNull()
    const info = within(dialog).getByText(en['backup.secrets'])
    const field = within(dialog).getByLabelText(en['backup.passwordRepeat'])
    expect(field.compareDocumentPosition(info) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('downloads the backup without a password when both fields stay empty', async () => {
    backup.mockResolvedValue('{"jobs":[]}')
    const dialog = await openExport()
    await confirmExport(dialog)
    await waitFor(() => expect(downloaded).toHaveBeenCalled())
    expect(backup).toHaveBeenCalledWith('')
    expect(downloaded.mock.calls[0][0]).toMatch(/^arrowloop-\d{4}-\d{2}-\d{2}\.json$/)
    expect(downloaded.mock.calls[0][1]).toBe('{"jobs":[]}')
  })

  it('locks the key with the password once it is typed the same twice', async () => {
    backup.mockResolvedValue('{}')
    const dialog = await openExport()
    fireEvent.change(within(dialog).getByLabelText(en['backup.password']), { target: { value: 'open sesame' } })
    fireEvent.change(within(dialog).getByLabelText(en['backup.passwordRepeat']), { target: { value: 'open sesame' } })
    await confirmExport(dialog)
    await waitFor(() => expect(backup).toHaveBeenCalledWith('open sesame'))
  })

  it('downloads right away, without the window, when a backup password is set', async () => {
    backup.mockResolvedValue('{"jobs":[]}')
    render(<BackupRow locked />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(en['backup.export']) }))
    })
    await waitFor(() => expect(downloaded).toHaveBeenCalled())
    expect(backup).toHaveBeenCalledWith('')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the window open while the two passwords differ', async () => {
    const dialog = await openExport()
    fireEvent.change(within(dialog).getByLabelText(en['backup.password']), { target: { value: 'open sesame' } })
    fireEvent.change(within(dialog).getByLabelText(en['backup.passwordRepeat']), { target: { value: 'open sesam' } })
    await confirmExport(dialog)
    expect(await screen.findByText(en['backup.passwordMismatch'])).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(backup).not.toHaveBeenCalled()
  })
})
