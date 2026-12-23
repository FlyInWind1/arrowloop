// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import type { Finding } from '../lib/anomalies'
import type { Job, OtherInstance, RawJob, Run } from '../lib/api'
import type { NavCounts } from '../lib/navModel'
import { OpenJob } from '../lib/openJob'
import { ToastProvider } from '../lib/toast'

const config = vi.fn(() => Promise.resolve({ jobs: [] as RawJob[] }))
const run = vi.fn((name: string) => Promise.resolve({ job: name, status: 'started' }))
const instances = vi.fn(() => Promise.resolve([] as OtherInstance[]))

vi.mock('../lib/api', () => ({
  api: {
    hosts: () => Promise.resolve({ asks: false, allowed: [], waiting: [] }),
    config: () => config(),
    settings: () => Promise.resolve({}),
    volumes: () => Promise.resolve({ volumes: [] }),
    remotes: () => Promise.resolve({ remotes: [], backends: [] }),
    run: (name: string) => run(name),
    stopJob: () => Promise.resolve({ stopped: true }),
    instances: () => instances(),
  },
}))

const { Overview } = await import('./Overview')

globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

function ran(id: number, job: string, err = ''): Run {
  const at = new Date(Date.now() - id * 60_000).toISOString()
  return {
    ID: id, Job: job, Started: at, Finished: at, Copied: 3, Moved: 0, Trashed: 1, Conflicts: 0,
    DirsMade: 0, DirsRemoved: 0, Unchanged: 0, Skipped: 0, Err: err,
  }
}

function job(name: string, over: Partial<Job> = {}): Job {
  return {
    name,
    left: `D:/${name}`,
    right: `nas:${name}`,
    direction: 'both',
    schedule: '',
    watch: false,
    disabled: false,
    running: false,
    lastSuccess: null,
    recent: [ran(1, name)],
    ...over,
  }
}

const none: NavCounts = { running: 0, conflicts: 0, trash: 0, findings: 0 }
const opened = vi.fn((_name: string) => undefined)

function page({
  jobs = [job('photos'), job('music')],
  runs = [] as Run[],
  findings = [] as Finding[],
  counts = none,
  anomalies = true,
}: { jobs?: Job[]; runs?: Run[]; findings?: Finding[]; counts?: NavCounts; anomalies?: boolean } = {}) {
  render(
    <ToastProvider>
      <OpenJob.Provider value={opened}>
        <Overview
          jobs={jobs}
          runs={runs}
          findings={findings}
          counts={counts}
          anomalies={anomalies}
          progress={{}}
          onSaved={() => undefined}
        />
      </OpenJob.Provider>
    </ToastProvider>,
  )
}

const tiles = () => [...document.querySelectorAll('[data-testid="overview-head"] li')].map((li) => li.textContent)
const tile = (label: string) => within(screen.getByTestId('overview-head')).getByText(label).closest('button') as HTMLButtonElement

beforeEach(() => {
  config.mockReset()
  config.mockImplementation(() => Promise.resolve({ jobs: [] }))
  run.mockClear()
  instances.mockReset()
  instances.mockImplementation(() => Promise.resolve([]))
  opened.mockClear()
  window.history.replaceState(null, '', '/dashboard')
})
afterEach(cleanup)

describe('the overview', () => {
  it('says all is well in one calm line when nothing waits', () => {
    page()
    expect(screen.getByText('All is well', { selector: '.glim-status-summary-title' })).toBeTruthy()
    expect(document.querySelector('.glim-status-summary-needs')).toBeNull()
  })

  it('says something waits for the person in the colour of a failed run', () => {
    page({ jobs: [job('photos', { recent: [ran(1, 'photos', 'disk full')] }), job('music')], counts: { ...none, conflicts: 2 } })
    expect(screen.getByText('Waiting for you', { selector: '.glim-status-summary-title' })).toBeTruthy()
    expect(document.querySelector('.glim-status-summary')!.getAttribute('data-tone')).toBe('fail')
    expect(tiles()).toEqual(['1FailedShow', '2ConflictsResolve'])
  })

  it('shows a tile only for the counts that want something, each leading to its page', () => {
    page({
      jobs: [job('photos', { running: true }), job('music', { disabled: true }), job('docs', { recent: [ran(1, 'docs', 'gone')] })],
      counts: { running: 1, conflicts: 4, trash: 7, findings: 2 },
    })
    expect(tiles()).toEqual(['1FailedShow', '4ConflictsResolve', '2AnomaliesReview'])
    fireEvent.click(tile('Failed'))
    expect(window.location.pathname).toBe('/jobs')
    fireEvent.click(tile('Anomalies'))
    expect(window.location.pathname).toBe('/anomalies')
  })

  it('counts every anomaly, whether it holds its job or only notes something', () => {
    const finding = (id: string, held: boolean) => ({ id, job: 'photos', held }) as Finding
    page({ findings: [finding('a', true), finding('b', false)], counts: { ...none, findings: 2 } })
    expect(tiles()).toEqual(['2AnomaliesReview'])
  })

  it('leaves the anomalies out while the notes are off', () => {
    page({ anomalies: false, counts: { ...none, findings: 3 } })
    expect(tiles().some((text) => text?.includes('Anomalies'))).toBe(false)
  })

  it('shows how many jobs are in order and the last run when nothing waits', () => {
    page()
    expect(tiles()[0]).toBe('2Jobs in orderShow')
    expect(tiles()[1]).toContain('Last run')
  })

  it('follows a count to its page from anywhere on its tile', () => {
    page({ counts: { ...none, conflicts: 1 } })
    fireEvent.click(tile('Conflicts'))
    expect(window.location.pathname).toBe('/conflicts')
  })

  it('lists the jobs in the order it is given, each leading to its page, with Run now', async () => {
    page({ jobs: [job('music'), job('photos')] })
    const jobs = screen.getByText('Jobs', { selector: 'h2 *' }).closest('.glim-panel') as HTMLElement
    const links = within(jobs).getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(links).toEqual(['/jobs/music', '/jobs/photos'])
    fireEvent.click(within(jobs).getAllByRole('button', { name: 'Run now' })[1]!)
    await waitFor(() => expect(run).toHaveBeenCalledWith('photos'))
    expect(opened).not.toHaveBeenCalled()
  })

  it('puts More before Run now on a job line', () => {
    page({ jobs: [job('music')] })
    const jobs = screen.getByText('Jobs', { selector: 'h2 *' }).closest('.glim-panel') as HTMLElement
    const more = within(jobs).getByRole('button', { name: 'More' })
    const run = within(jobs).getByRole('button', { name: 'Run now' })
    expect(more.compareDocumentPosition(run) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('opens a job from a click on its line', () => {
    page()
    fireEvent.click(screen.getByText('music').closest('li')!)
    expect(opened).toHaveBeenCalledWith('music')
  })

  it('shows the latest runs with what they moved, and leads to the whole history', () => {
    page({ runs: [ran(1, 'photos'), ran(2, 'music', 'disk full')] })
    expect(screen.getByText('copied: 3 · trashed: 1', { exact: false })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Every run' }))
    expect(window.location.pathname).toBe('/history')
    expect(localStorage.getItem('arrowloop.history.lastView')).toBe('"runs"')
  })

  it('shows the jobs card empty like every other card, and leaves adding a job to the action bar', async () => {
    page({ jobs: [] })
    expect(document.querySelector('.glim-status-summary')).toBeNull()
    const empty = document.querySelector('[data-glim="EmptyState"]') as HTMLElement
    expect(empty.querySelector('.glim-empty-title')?.textContent).toBe('No jobs yet.')
    expect(empty.querySelector('.glim-empty-hint, button')).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a job' }).hasAttribute('disabled')).toBe(false))
  })

  it('shows a paired instance with its next run, and inside another instance\'s window its jobs, when each ran and its latest runs behind Open', async () => {
    // Elsewhere Open shows the instance's whole interface instead.
    const base = document.createElement('base')
    base.href = `/remote/${'e'.repeat(40)}/WINDOWKEY/`
    document.head.append(base)
    onTestFinished(() => base.remove())
    const backup = job('backup', { recent: [ran(3, 'backup', 'disk full')], nextRun: new Date(Date.now() + 3_600_000).toISOString() })
    const mail = job('mail', { recent: [ran(1, 'mail'), ran(5, 'mail')] })
    instances.mockImplementation(() =>
      Promise.resolve([{ id: 'n1', name: 'Attic NAS', deployment: 'server', state: 'ok', jobs: [backup, mail] } as OtherInstance]),
    )
    page()
    const card = (await screen.findByText('Attic NAS')).closest('[data-glim="InstanceCard"]') as HTMLElement
    expect(card.querySelector('.glim-instance-note')?.textContent).toMatch(/^Next run /)
    fireEvent.click(within(card).getByRole('button', { name: 'Open' }))
    const window_ = await screen.findByRole('dialog', { name: 'Attic NAS' })
    expect(window_.querySelector('li[data-job="backup"]')!.textContent).toMatch(/last run .*next run/)
    const runs = within(window_).getByTestId('instance-runs')
    expect(within(runs).getByText('Last runs')).toBeTruthy()
    expect(within(runs).getAllByRole('listitem').map((li) => li.querySelector('.truncate')?.textContent)).toEqual(['mail', 'backup', 'mail'])
  })

  it('says when an instance that is away was last seen, without its jobs', async () => {
    const seen = Math.floor(Date.now() / 1000) - 600
    instances.mockImplementation(() =>
      Promise.resolve([{ id: 'n1', name: 'Attic NAS', deployment: 'server', state: 'away', lastSeen: seen } as OtherInstance]),
    )
    page()
    const card = (await screen.findByText('Attic NAS')).closest('[data-glim="InstanceCard"]') as HTMLElement
    expect(within(card).getByText(/Not reachable, last seen/)).toBeTruthy()
    expect(within(card).queryByTestId('instance-runs')).toBeNull()
    expect(within(card).queryByRole('button', { name: 'Run now' })).toBeNull()
  })

  it('shows the paired instances only once there are any', async () => {
    instances.mockImplementation(() =>
      Promise.resolve([{ id: 'n1', name: 'Attic NAS', deployment: 'server', state: 'ok', jobs: [job('backup')] } as OtherInstance]),
    )
    page()
    expect(await screen.findByText('Attic NAS')).toBeTruthy()
    cleanup()
    instances.mockImplementation(() => Promise.resolve([]))
    page()
    await waitFor(() => expect(instances).toHaveBeenCalled())
    expect(screen.queryByText('Attic NAS')).toBeNull()
  })
})
