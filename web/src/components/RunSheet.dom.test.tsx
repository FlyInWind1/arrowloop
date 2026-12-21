// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Job, Run, RunEntry } from '../lib/api'
import { LiveJobs, type Live } from '../lib/live'
import { Places } from '../lib/places'

const copyText = vi.fn((_text: string) => Promise.resolve(true))
const download = vi.fn((_name: string, _body: string) => undefined)

vi.mock('@glimstone/core', async (real) => ({ ...(await real<object>()), copyText: (text: string) => copyText(text) }))
vi.mock('../lib/download', () => ({ download: (name: string, body: string) => download(name, body) }))
vi.mock('../lib/api', () => ({
  api: {
    runEntries: () =>
      Promise.resolve([
        {
          Kind: 'skip',
          Side: 'right',
          Path: 'Camera/b.jpg',
          Note: 'permission denied',
          Size: 0,
          At: new Date(2026, 10, 16, 20, 27, 9).toISOString(),
        },
      ] as RunEntry[]),
  },
}))

const { RunSheet } = await import('./RunSheet')

afterEach(() => {
  cleanup()
  copyText.mockClear()
  download.mockClear()
})

const photos = { name: 'Photos', left: '/home/me/Photos', right: '/mnt/nas/Photos' } as Job

const run = {
  ID: 12,
  Job: 'Photos',
  Started: new Date(2026, 10, 16, 20, 27, 0).toISOString(),
  Finished: new Date(2026, 10, 16, 20, 27, 31).toISOString(),
  Copied: 0,
  Moved: 0,
  Trashed: 0,
  Conflicts: 0,
  DirsMade: 0,
  DirsRemoved: 0,
  Unchanged: 0,
  Skipped: 1,
  Err: '',
} as Run

function open(shown: Run = run, moving: Live['moving'] = {}) {
  render(
    <LiveJobs.Provider value={{ jobs: [photos], findings: [], conflicted: [], progress: {}, speeds: {}, moving, onSaved: () => undefined }}>
      <Places.Provider value={{ jobs: [photos], drives: [], targets: [] }}>
        <RunSheet run={shown} onClose={() => undefined} />
      </Places.Provider>
    </LiveJobs.Provider>,
  )
}

describe('a run window', () => {
  it('copies the run as text and says so', async () => {
    open()
    await screen.findByText('Camera/b.jpg')
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    await screen.findByRole('button', { name: 'Copied' })
    const [text] = copyText.mock.calls[0]!
    expect(text).toContain('Job: Photos\n')
    expect(text).toContain('\nLeft for later: 1\n')
    expect(text).toContain('\n20:27:09\t[Left alone] Failed\tCamera/b.jpg\tpermission denied\n')
  })

  it('saves the same text as a file named after the job and its start', async () => {
    open()
    await screen.findByText('Camera/b.jpg')
    fireEvent.click(screen.getByRole('button', { name: 'Save as a text file' }))
    await waitFor(() => expect(download).toHaveBeenCalledOnce())
    const [name, body] = download.mock.calls[0]!
    expect(name).toBe('arrowloop-Photos-2026-11-16_202700.txt')
    expect(body).toContain('Started: 2026-11-16 20:27:00\n')
  })
})

describe('the window of a run still going', () => {
  const going = { ...run, Finished: '', Running: true } as Run
  const moving = { Photos: [{ path: 'Camera/c.jpg', bytes: 30, size: 120, side: 'right' }] }

  it('shows the file in transfer beside the ones done, and copies only those done', async () => {
    open(going, moving)
    expect(await screen.findByText('Camera/c.jpg')).toBeTruthy()
    expect(screen.getByText('Camera/b.jpg')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    await screen.findByRole('button', { name: 'Copied' })
    expect(copyText.mock.calls[0]![0]).not.toContain('Camera/c.jpg')
  })

  it('shows none once the run has ended', async () => {
    open(run, moving)
    await screen.findByText('Camera/b.jpg')
    expect(screen.queryByText('Camera/c.jpg')).toBeNull()
  })
})
