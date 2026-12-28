// @vitest-environment jsdom
// One Import button takes our own backup and the files of FolderSync and
// luckyBackup. The cases worth guarding: the other programs' files show what
// they add before anything is saved, our own backup still asks before it
// replaces everything, and a locked one asks for its password on the way back.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const checkImport = vi.fn()
const applyImport = vi.fn()
const restoreConfig = vi.fn()
const backup = vi.fn()
const config = vi.fn()
const saveConfig = vi.fn()
let phone = false
vi.mock('../../lib/api', async (original) => ({
  ...(await original<typeof import('../../lib/api')>()),
  api: {
    checkImport: (file: unknown, password?: string) => (password ? checkImport(file, password) : checkImport(file)),
    applyImport: (file: unknown) => applyImport(file),
    restoreConfig: (doc: string, password: string) => restoreConfig(doc, password),
    backup: () => backup(),
    capabilities: () => Promise.resolve({ window: false, device: phone, version: 'test' }),
    config: () => config(),
    saveConfig: (jobs: unknown) => saveConfig(jobs),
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
import { reauthClient } from '../../lib/signIn'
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
  for (const f of [checkImport, applyImport, restoreConfig, backup, config, saveConfig, picked, downloaded]) f.mockReset()
  phone = false
  sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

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
    expect(dialog.textContent).toContain('nas (sftp, nas.lan)')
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
    expect(within(dialog).queryByLabelText(en['backup.password'])).toBeNull()
    expect(within(dialog).getByText(en['backup.noJobs'])).toBeTruthy()
  })

  it('lists the jobs and targets an ArrowLoop backup leaves before it asks', async () => {
    picked.mockResolvedValue({ name: 'arrowloop.json', text: '{"jobs":[]}' })
    checkImport.mockResolvedValue({
      ...plan,
      source: 'ArrowLoop',
      fillIn: [],
      skipped: [],
      replaced: [{ name: 'cloud', type: 'webdav', settings: { url: 'https://cloud.example' } }],
      kept: [{ name: 'box', type: 'dropbox', settings: {} }],
      plain: true,
    })
    await importFile()
    const dialog = await screen.findByRole('dialog')
    for (const said of [
      en['backup.plain'],
      en['backup.jobs'],
      'Documents: /home/reeve/Documents → nas:/backup',
      'nas (sftp, nas.lan)',
      en['backup.replaced'],
      'cloud (webdav, https://cloud.example)',
      en['backup.kept'],
      'box (dropbox)',
    ])
      expect(within(dialog).getByText(said)).toBeTruthy()
    expect(restoreConfig).not.toHaveBeenCalled()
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

const ownLocked = { name: 'arrowloop-2026-12-05.json', text: '{"arrowloopBackup": {"salts": ["YQ=="], "mark": "bQ==", "age": "YWdl"}}' }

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
    checkImport.mockImplementation((_file: unknown, password?: string) => {
      if (password === 'open sesame') return Promise.resolve({ ...plan, source: 'ArrowLoop' })
      return Promise.reject(new ApiError('locked', 400, password ? 'backup-password' : 'backup-locked'))
    })
  })

  async function type(password: string) {
    fireEvent.change(await screen.findByLabelText(en['backup.password']), { target: { value: password } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: en['signin.reauth.confirm'] }))
    })
  }

  it('shows its jobs once the password is typed and is put back with it', async () => {
    restoreConfig.mockReturnValue(new Promise(() => {}))
    await importFile()
    await type('open sesame')
    expect(await screen.findByText('Documents: /home/reeve/Documents → nas:/backup')).toBeTruthy()
    expect(restoreConfig).not.toHaveBeenCalled()
    await confirmImport()
    expect(restoreConfig).toHaveBeenCalledWith(ownLocked.text, 'open sesame')
  })

  it('asks again after a wrong password, saying so', async () => {
    await importFile()
    await type('guess')
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText(en['backup.wrongPassword'])).toBeTruthy()
    expect(dialog.querySelector('input')?.value).toBe('')
    expect(restoreConfig).not.toHaveBeenCalled()
  })
})

describe('the network limits of the jobs on a phone', () => {
  const limited = { name: 'Photos', noMobile: true }
  const own = { name: 'arrowloop-2026-11-07.json', text: '{"jobs":[]}' }
  const asFile = (jobs: object[]) => config.mockResolvedValueOnce({ jobs })

  async function restoreOwn() {
    picked.mockResolvedValue(own)
    checkImport.mockResolvedValue({ source: 'ArrowLoop', jobs: [], targets: [], fillIn: [], skipped: [] })
    restoreConfig.mockResolvedValue({ jobs: 1 })
    await importFile()
    await confirmImport()
    await waitFor(() => expect(restoreConfig).toHaveBeenCalled())
  }
  async function addProfile() {
    picked.mockResolvedValue(profile)
    checkImport.mockResolvedValue(plan)
    applyImport.mockResolvedValue(plan)
    await importFile()
    await screen.findByRole('dialog')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${en['import.add']}$`) }))
    })
    await waitFor(() => expect(applyImport).toHaveBeenCalled())
  }
  /** The row as it stands once the page has loaded again. */
  const reloaded = () => {
    cleanup()
    render(<BackupRow />)
  }

  beforeEach(() => {
    phone = true
  })

  it('go over to the jobs of a backup that names none, which is said once', async () => {
    asFile([limited])
    asFile([{ name: 'Documents' }])
    await restoreOwn()
    await waitFor(() => expect(saveConfig).toHaveBeenCalledWith([{ name: 'Documents', noMobile: true }]))
    reloaded()
    expect(screen.getByRole('status').textContent).toBe(en['settings.importedLimits'])
    reloaded()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('leave a backup alone that names its own', async () => {
    asFile([limited])
    asFile([{ name: 'Documents', wifis: ['Home'] }])
    await restoreOwn()
    await waitFor(() => expect(config).toHaveBeenCalledTimes(2))
    expect(saveConfig).not.toHaveBeenCalled()
    reloaded()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('do not keep a backup from being restored when the jobs before cannot be read', async () => {
    config.mockRejectedValue(new Error('broken file'))
    await restoreOwn()
    expect(saveConfig).not.toHaveBeenCalled()
    expect(screen.queryByText('broken file')).toBeNull()
  })

  it('are named as not carried over when saving them fails, with the backup in place', async () => {
    asFile([limited])
    asFile([{ name: 'Documents' }])
    saveConfig.mockRejectedValue(new Error('disk full'))
    await restoreOwn()
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
    reloaded()
    expect(screen.getByRole('status').textContent).toBe(`${en['settings.imported']}\ndisk full`)
  })

  it('go over to the jobs another program brings, beside the ones already here', async () => {
    asFile([limited])
    asFile([limited, { name: 'Documents' }])
    await addProfile()
    await waitFor(() => expect(saveConfig).toHaveBeenCalledWith([limited, { name: 'Documents', noMobile: true }]))
  })

  it('are not asked about on an instance that is no phone', async () => {
    phone = false
    await restoreOwn()
    cleanup()
    await addProfile()
    expect(config).not.toHaveBeenCalled()
    expect(saveConfig).not.toHaveBeenCalled()
  })
})

describe('the export', () => {
  it('stays silent when the password question is cancelled', async () => {
    backup.mockRejectedValue(Object.assign(new ApiError('signInAgain', 403, 'signInAgain'), { askPassword: true }))
    const stop = reauthClient.reauth.subscribe(() => {})
    render(<BackupRow />)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(en['backup.export']) }))
    await waitFor(() => expect(reauthClient.reauth.state().asking).toBe(true))
    await act(async () => reauthClient.reauth.cancel())
    stop()
    expect(downloaded).not.toHaveBeenCalled()
    expect(document.querySelector('.glim-shake')).toBeNull()
  })

  it('downloads the file right away under today\'s date, without a window', async () => {
    vi.setSystemTime(new Date(2026, 0, 2, 0, 1))
    backup.mockResolvedValue('{"jobs":[]}')
    render(<BackupRow />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(en['backup.export']) }))
    })
    await waitFor(() => expect(downloaded).toHaveBeenCalled())
    expect(downloaded.mock.calls[0][0]).toBe('arrowloop-2026-01-02.json')
    expect(downloaded.mock.calls[0][1]).toBe('{"jobs":[]}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
