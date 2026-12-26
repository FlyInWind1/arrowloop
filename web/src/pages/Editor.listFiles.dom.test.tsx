// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SharedListEditor } from '../components/SharedLists'
import type { RawJob } from '../lib/api'
import { HostContext, type Host } from '../lib/host'
import { openPart } from '../lib/jobPartForTests'

vi.mock('../lib/api', async (original) => {
  const real = await original<typeof import('../lib/api')>()
  return { ...real, api: { ...real.api, config: () => Promise.resolve({ jobs: [] }) } }
})

import { JobForm } from './Editor'

globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

afterEach(cleanup)

const SETS = { Photos: ['*.jpg'] }
const FILES = { rsync: ['*.log', '**/*.log/**'] }

const host: Host = {
  browse: () => Promise.resolve({ path: '/', parent: '', entries: [] }),
  excludeSets: () => Promise.resolve(['Photos', 'rsync']),
  sharedLists: () => Promise.resolve({ sets: SETS, files: FILES, folder: '/config/lists', jobs: [] }),
  saveSharedLists: () => Promise.resolve(),
}

function form(job: RawJob) {
  render(
    <HostContext.Provider value={host}>
      <JobForm job={job} remotes={[]} patch={vi.fn()} />
    </HostContext.Provider>,
  )
  openPart('Which files')
}

const base: RawJob = { name: 'camera', left: '/a', right: '/b', state: 'camera.db' }

describe('lists read from files', () => {
  it('are offered in the job form beside the others', async () => {
    form(base)
    const field = await screen.findByRole('combobox', { name: 'Exclusions' })
    fireEvent.click(field)
    const list = await screen.findByRole('listbox', { name: 'Exclusions' })
    const names = within(list).getAllByRole('option').map((o) => o.textContent)
    expect(names).toEqual(['Photos', 'rsync', 'New list…'])
  })

  it('show their patterns in the job form without letting them be edited', async () => {
    form({ ...base, excludeSets: ['rsync'] })
    const patterns = await screen.findByDisplayValue(/\*\.log/)
    expect(patterns).toHaveProperty('readOnly', true)
    expect(screen.getByText(/\/config\/lists\/rsync\.txt/)).toBeTruthy()
  })

  it('stand in the list editor to read, apart from the lists it edits', () => {
    render(<SharedListEditor sets={SETS} files={FILES} onChange={vi.fn()} />)
    const patterns = screen.getByDisplayValue(/\*\.log/)
    expect(patterns).toHaveProperty('readOnly', true)
    expect(screen.getByText(/lists\/rsync\.txt/)).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(1)
  })

  it('name the whole path of their file inside the container, and where it lies on the host', () => {
    render(<SharedListEditor sets={SETS} files={FILES} folder="/config/lists" onChange={vi.fn()} />)
    const line = screen.getByText(/rsync\.txt/)
    expect(line.textContent).toContain('This list comes from the file /config/lists/rsync.txt.')
    expect(line.textContent).toContain('/mnt/user/appdata/arrowloop/lists/rsync.txt')
  })

  it('name the whole path where the engine runs without a container', () => {
    render(<SharedListEditor sets={SETS} files={FILES} folder="/home/ada/.config/arrowloop/lists" onChange={vi.fn()} />)
    const line = screen.getByText(/rsync\.txt/)
    expect(line.textContent).toContain('/home/ada/.config/arrowloop/lists/rsync.txt')
    expect(line.textContent).not.toContain('Unraid')
  })

  it('join a Windows folder the Windows way', () => {
    render(<SharedListEditor sets={SETS} files={FILES} folder="C:\Users\ada\AppData\Roaming\ArrowLoop\lists" onChange={vi.fn()} />)
    expect(screen.getByText(/rsync\.txt/).textContent).toContain('C:\\Users\\ada\\AppData\\Roaming\\ArrowLoop\\lists\\rsync.txt')
  })
})
