// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, type Job, type OtherInstance, type RawJob } from '../lib/api'
import { openPart } from '../lib/jobPartForTests'
import { ToastProvider } from '../lib/toast'

const CELLAR = 'c'.repeat(40)

const raw = (): RawJob => ({ name: 'Photos', left: '/mnt/user/photos', right: 'vault:photos', state: 'state/Photos.db' })

const photos: Job = {
  name: 'Photos',
  left: '/mnt/user/photos',
  right: 'vault:photos',
  direction: 'both',
  schedule: '0 3 * * *',
  watch: false,
  disabled: false,
  running: false,
  lastSuccess: null,
  recent: [],
}
const cellar: OtherInstance = { id: CELLAR, name: 'Cellar', deployment: 'container', state: 'ok', jobs: [photos] }

const instances = vi.fn()
const instanceJob = vi.fn()
const saveInstanceJob = vi.fn()
const instancePlaces = vi.fn()
const browseOnInstance = vi.fn()
const browse = vi.fn()
const settings = vi.fn()
vi.mock('../lib/api', async (original) => ({
  ...(await original<typeof import('../lib/api')>()),
  api: {
    instances: () => instances(),
    connect: () => Promise.resolve({ members: [], away: [] }),
    instanceJob: (id: string, name: string) => instanceJob(id, name),
    saveInstanceJob: (id: string, name: string, job: RawJob) => saveInstanceJob(id, name, job),
    instancePlaces: (id: string) => instancePlaces(id),
    browseOnInstance: (id: string, path?: string) => browseOnInstance(id, path),
    browse: (path?: string) => browse(path),
    settings: () => settings(),
    runOnInstance: () => Promise.resolve({}),
    stopOnInstance: () => Promise.resolve({}),
  },
}))

import { RemoteJob } from './RemoteJob'

globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

beforeEach(() => {
  for (const f of [instances, instanceJob, saveInstanceJob, instancePlaces, browseOnInstance, browse, settings]) f.mockReset()
  instances.mockResolvedValue([cellar])
  instanceJob.mockResolvedValue({ job: raw(), defaults: {} })
  instancePlaces.mockResolvedValue({ targets: [{ name: 'vault', type: 'sftp' }], drives: [], excludeSets: ['media'] })
  browseOnInstance.mockResolvedValue({ path: '/mnt/user', parent: '/mnt', entries: [{ name: 'photos', path: '/mnt/user/photos' }] })
})
afterEach(cleanup)

function page() {
  render(
    <ToastProvider>
      <RemoteJob instance={CELLAR} name="Photos" back="/instances" />
    </ToastProvider>,
  )
}

async function openEditor() {
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'More' }))
  fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Edit' }))
  return screen.findByRole('dialog', { name: 'Edit Photos on Cellar' })
}

describe('a job of another instance', () => {
  it('opens as a job page marked with the instance it belongs to', async () => {
    page()
    expect(await screen.findByRole('heading', { level: 1, name: 'Photos' })).toBeTruthy()
    expect(screen.getByText('On Cellar')).toBeTruthy()
    expect(instanceJob).toHaveBeenCalledWith(CELLAR, 'Photos')
  })

  it('keeps Run now in view and Pause and Edit in More', async () => {
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    expect(within(await screen.findByRole('menu')).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Pause', 'Edit'])
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Run now' })).toBeTruthy()
    for (const name of ['More', 'Run now']) expect(screen.getByRole('button', { name }).classList.contains('glim-btn-key')).toBe(true)
  })

  it('saves its changes on the instance it belongs to', async () => {
    saveInstanceJob.mockImplementation((_id: string, _name: string, job: RawJob) => Promise.resolve({ job, defaults: {} }))
    const dialog = await openEditor()
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Left side' }), { target: { value: '/mnt/user/pictures' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(saveInstanceJob).toHaveBeenCalledWith(CELLAR, 'Photos', expect.objectContaining({ name: 'Photos', left: '/mnt/user/pictures' })),
    )
    expect(await screen.findByText('Saved on Cellar.')).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit Photos on Cellar' })).toBeNull())
  })

  it('keeps the editor open with what the instance refused', async () => {
    saveInstanceJob.mockRejectedValue(new Error('job "Photos" schedule "every tuesday": expected exactly 5 fields'))
    const dialog = await openEditor()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/expected exactly 5 fields/)).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'Edit Photos on Cellar' })).toBeTruthy()
  })

  it('asks for an update when an older instance does not know a setting', async () => {
    saveInstanceJob.mockRejectedValue(new Error('parse /config/arrowloop.json.checking: json: unknown field "links"'))
    const dialog = await openEditor()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/Cellar runs an older ArrowLoop/)).toBeTruthy()
    expect(screen.queryByText(/arrowloop\.json\.checking/)).toBeNull()
  })

  it('says in the reader\'s words why the instance refused a side', async () => {
    saveInstanceJob.mockRejectedValue(new ApiError('refused', 400, 'group-side-share', { side: '\\\\nas\\photos', name: 'Cellar' }))
    const dialog = await openEditor()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Network shares are chosen on Cellar itself, so \\\\nas\\photos cannot be set from here.')).toBeTruthy()
  })

  it('says why the name and sides of a job with commands stay as they are', async () => {
    saveInstanceJob.mockRejectedValue(new ApiError('refused', 400, 'group-commands', { side: '', name: 'Cellar' }))
    const dialog = await openEditor()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/runs commands before or after its runs on Cellar/)).toBeTruthy()
  })

  it('leaves the trash to the instance the job belongs to', async () => {
    const dialog = await openEditor()
    expect(within(dialog).queryByText('Keep a trash on each side')).toBeNull()
  })

  it('picks a folder among the folders of the instance it belongs to', async () => {
    const dialog = await openEditor()
    fireEvent.click(within(dialog).getAllByRole('button', { name: /Browse targets$/ })[0])
    const picker = await screen.findByRole('dialog', { name: 'Choose a folder on Cellar' })
    await waitFor(() => expect(browseOnInstance).toHaveBeenCalledWith(CELLAR, '/mnt/user/photos'))
    expect(browse).not.toHaveBeenCalled()
    expect(within(within(picker).getByRole('list', { name: 'Drives and roots' })).getByText('vault')).toBeTruthy()
    expect(within(picker).queryByRole('button', { name: 'New folder' })).toBeNull()
  })

  it('names the patterns a job takes and the ones it leaves together, under which files', async () => {
    await openEditor()
    const files = openPart('Which files')
    expect(within(files).getByText('Own inclusions')).toBeTruthy()
    expect(within(files).getByText('Own exclusions')).toBeTruthy()
  })

  it('offers the shared lists of the instance it belongs to, to include and to exclude', async () => {
    const dialog = await openEditor()
    openPart('Which files')
    for (const side of ['Inclusions', 'Exclusions']) {
      fireEvent.click(await within(dialog).findByRole('combobox', { name: side }))
      expect(await screen.findByRole('option', { name: 'media' })).toBeTruthy()
      fireEvent.keyDown(within(dialog).getByRole('combobox', { name: side }), { key: 'Escape' })
    }
    expect(settings).not.toHaveBeenCalled()
  })

  it('asks to update an instance that cannot have its jobs edited yet', async () => {
    instanceJob.mockRejectedValue(new Error('no such address for the group: GET /api/jobs/Photos/config'))
    page()
    expect(await screen.findByText(/Cellar runs an older ArrowLoop/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Run now' })).toBeTruthy()
  })

  it('says so when the instance is not there', async () => {
    instances.mockResolvedValue([{ id: CELLAR, name: 'Cellar', deployment: 'container', state: 'away', lastSeen: 0 }])
    instanceJob.mockRejectedValue(new Error('no instance of the group goes by that id right now'))
    page()
    expect(await screen.findByText(/Not reachable/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull()
  })

  it('leads to the password when the instance asks this one for one', async () => {
    instances.mockResolvedValue([{ id: CELLAR, name: 'Cellar', deployment: 'container', state: 'locked' }])
    instanceJob.mockRejectedValue(new ApiError('this instance has a password', 403, 'instanceNeedsSignin'))
    page()
    expect(await screen.findByText(/^This instance has a password, so it only opens on an instance that has one too/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Set a password' }))
    expect(window.location.pathname).toBe('/settings/security')
  })
})
