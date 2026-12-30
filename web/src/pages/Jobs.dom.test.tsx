// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Finding } from '../lib/anomalies'
import type { Job, OtherInstance, RawJob, Run, RunEvent } from '../lib/api'
import type { JobGroup } from '../lib/jobGroups'
import { GoTo } from '../lib/goTo'
import { en } from '../lib/i18n.data'
import { NARROW_QUERY } from '../lib/narrow'
import { OpenJob } from '../lib/openJob'
import { ToastProvider } from '../lib/toast'

const pair = (): RawJob[] => [
  { name: 'photos', left: 'D:/Photos', right: 'nas:photos', state: 'state/photos.db' },
  { name: 'music', left: 'D:/Music', right: 'nas:music', state: 'state/music.db' },
]
let phone = false
const config = vi.fn(() => Promise.resolve({ jobs: pair() }))
const saveConfig = vi.fn((jobs: RawJob[]) => Promise.resolve({ jobs }))
const run = vi.fn((name: string) => Promise.resolve({ job: name, status: 'started' }))
const stopJob = vi.fn((_name: string) => Promise.resolve({ stopped: true }))
const orderJobs = vi.fn((names: string[]) => Promise.resolve({ jobs: names.length }))
const saveGroups = vi.fn((groups: JobGroup[], _jobs: { job: string; group: string }[]) => Promise.resolve({ groups }))
const runGroup = vi.fn((id: string) => Promise.resolve({ group: id }))
const instances = vi.fn(() => Promise.resolve([] as OtherInstance[]))
const settings = vi.fn(() => Promise.resolve({} as { newJob?: Partial<RawJob> }))
const runOnInstance = vi.fn((_id: string, job: string) => Promise.resolve({ job, status: 'started' }))

vi.mock('../lib/api', () => ({
  api: {
    capabilities: () => Promise.resolve({ window: false, version: 'test', device: phone }),
    connect: () => Promise.resolve({ members: [], away: [] }),
    config: () => config(),
    saveConfig: (jobs: RawJob[]) => saveConfig(jobs),
    settings: () => settings(),
    volumes: () => Promise.resolve({ volumes: [] }),
    remotes: () => Promise.resolve({ remotes: [], backends: [] }),
    run: (name: string) => run(name),
    stopJob: (name: string) => stopJob(name),
    orderJobs: (names: string[]) => orderJobs(names),
    saveGroups: (groups: JobGroup[], jobs: { job: string; group: string }[]) => saveGroups(groups, jobs),
    runGroup: (id: string) => runGroup(id),
    instances: () => instances(),
    runOnInstance: (id: string, job: string) => runOnInstance(id, job),
  },
}))

const { Jobs } = await import('./Jobs')
const { followSettings } = await import('../lib/anomalyModule')
const { LiveJobs } = await import('../lib/live')

// jsdom cannot measure elements, which the selectors and the corner ask for.
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

function ran(job: string, err = ''): Run {
  const at = '2027-03-01T03:00:00Z'
  return {
    ID: 1, Job: job, Started: at, Finished: at, Copied: 1, Moved: 0, Trashed: 0, Conflicts: 0,
    DirsMade: 0, DirsRemoved: 0, Unchanged: 0, Skipped: 0, Err: err,
  }
}

function job(name: string, over: Partial<Job> = {}): Job {
  const raw = pair().find((j) => j.name === name)
  return {
    name,
    left: raw?.left ?? `D:/${name}`,
    right: raw?.right ?? `nas:${name}`,
    direction: 'both',
    schedule: '',
    watch: false,
    disabled: false,
    running: false,
    lastSuccess: null,
    recent: [ran(name)],
    ...over,
  }
}

const opened = vi.fn((_name: string) => undefined)
const went = vi.fn((_place: unknown) => undefined)
const saved = vi.fn()

function page({ jobs = [job('photos'), job('music')], findings = [] as Finding[], conflicts = [] as { job: string }[], progress = {} as Record<string, RunEvent>, speeds = {} as Record<string, number> } = {}) {
  render(
    <div className="glim-page-enter">
      <ToastProvider>
        <GoTo.Provider value={went}>
          <OpenJob.Provider value={opened}>
            <Jobs jobs={jobs} findings={findings} progress={progress} speeds={speeds} conflicts={conflicts} onSaved={saved} />
          </OpenJob.Provider>
        </GoTo.Provider>
      </ToastProvider>
    </div>,
  )
}

const row = (name: string) => screen.getByText(name).closest('li') as HTMLElement

/** Waits until the job list has loaded, which Add a job waits for too. */
const loaded = () =>
  waitFor(() => expect((screen.getByRole('button', { name: 'Add a job' }) as HTMLButtonElement).disabled).toBe(false))

const more = async (name: string) => {
  await loaded()
  fireEvent.click(within(row(name)).getByRole('button', { name: 'More' }))
  return within(await screen.findByRole('menu'))
}

beforeEach(() => {
  localStorage.clear()
  config.mockReset()
  config.mockImplementation(() => Promise.resolve({ jobs: pair() }))
  saveConfig.mockReset()
  saveGroups.mockClear()
  runGroup.mockClear()
  saveConfig.mockImplementation((jobs: RawJob[]) => Promise.resolve({ jobs }))
  run.mockClear()
  orderJobs.mockClear()
  opened.mockClear()
  went.mockClear()
  instances.mockReset()
  instances.mockImplementation(() => Promise.resolve([]))
  runOnInstance.mockClear()
})
afterEach(cleanup)

describe('the jobs page', () => {
  it('opens on the jobs, with no status head and no waiting card', async () => {
    const held: Finding = {
      id: 'f1', job: 'music', kind: 'delete', severity: 'critical', held: true, since: '', seen: '', open: true,
    }
    page({ findings: [held], conflicts: [{ job: 'photos' }] })
    await loaded()
    expect(screen.queryByTestId('status-head')).toBeNull()
    expect(screen.queryByText('Waiting')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull()
  })

  it('gives every job a card of its own, in the order the engine lists them', async () => {
    page()
    const rows = await screen.findAllByTestId('job-row')
    expect(rows.map((r) => r.querySelectorAll('.glim-notch-card').length)).toEqual([1, 1])
    expect(rows.map((r) => r.querySelector('h2')?.textContent)).toEqual(['photos', 'music'])
  })

  it('says on the card how old a file has to be before the job sends it', async () => {
    page({ jobs: [job('photos', { direction: 'leftToRight', minAgeDays: 30 }), job('music')] })
    const wait = en['jobs.fact.minAge'].replace('{days}', '30')
    await screen.findAllByTestId('job-row')
    expect(within(row('photos')).getByText(wait)).toBeTruthy()
    expect(within(row('music')).queryByText(/older than/)).toBeNull()
  })

  it('says on the card how long until the next run', async () => {
    const next = new Date(Date.now() + 150 * 60_000).toISOString()
    page({ jobs: [job('photos', { schedule: '@every 6h', nextRun: next }), job('music', { schedule: '@every 6h', nextRun: next, disabled: true })] })
    await screen.findAllByTestId('job-row')
    expect(within(row('photos')).getByText(/next run .*\(in 2\.5 h\)/)).toBeTruthy()
    expect(within(row('music')).queryByText(/in 2\.5 h/)).toBeNull()
  })

  it('says after the next run which network the job waits for', async () => {
    page({ jobs: [job('photos', { schedule: '@every 6h', nextRun: '2099-03-04T18:00:00Z', held: 'mobile' }), job('music')] })
    await screen.findAllByTestId('job-row')
    const badge = within(row('photos')).getByText(en['jobs.held.mobile'])
    expect(within(row('photos')).getByText(/next run/).compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(row('music')).queryByText(en['jobs.held.mobile'])).toBeNull()
  })
})

const shownOrder = () => screen.getAllByTestId('job-row').map((r) => r.getAttribute('data-job'))

describe('moving a job', () => {
  it('takes Alt and an arrow key on its name, says where it went and writes the whole order', async () => {
    page()
    await loaded()
    fireEvent.keyDown(screen.getByRole('button', { name: 'music' }), { key: 'ArrowUp', altKey: true })
    expect(shownOrder()).toEqual(['music', 'photos'])
    expect(screen.getByText('Moved music to place 1')).toBeTruthy()
    await waitFor(() => expect(orderJobs).toHaveBeenCalledWith(['music', 'photos']))
    await waitFor(() => expect(saved).toHaveBeenCalled())
  })

  it('moves from its menu too, where the move past the end is off', async () => {
    page()
    const menu = await more('photos')
    expect((menu.getByRole('menuitem', { name: 'Move up' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(menu.getByRole('menuitem', { name: 'Move down' }))
    expect(shownOrder()).toEqual(['music', 'photos'])
    await waitFor(() => expect(orderJobs).toHaveBeenCalledWith(['music', 'photos']))
  })

  it('writes nothing for a move past either end', async () => {
    page()
    await loaded()
    fireEvent.keyDown(screen.getByRole('button', { name: 'photos' }), { key: 'ArrowUp', altKey: true })
    expect(orderJobs).not.toHaveBeenCalled()
    expect(shownOrder()).toEqual(['photos', 'music'])
  })

  it('puts the jobs back when the engine refuses the order', async () => {
    orderJobs.mockImplementationOnce(() => Promise.reject(new Error('the file is read-only')))
    page()
    await loaded()
    fireEvent.keyDown(screen.getByRole('button', { name: 'music' }), { key: 'ArrowUp', altKey: true })
    await waitFor(() => expect(shownOrder()).toEqual(['photos', 'music']))
  })

  it('has no handle, and lifts a job held down with the mouse without opening it', async () => {
    page()
    await loaded()
    expect(screen.queryByRole('button', { name: /^Move / })).toBeNull()
    vi.useFakeTimers()
    try {
      fireEvent.pointerDown(row('music'), { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: 10 })
      act(() => vi.advanceTimersByTime(300))
      expect(row('music').className).toContain('glim-drag-lift')
      fireEvent.pointerUp(document, { pointerId: 1, pointerType: 'mouse' })
      fireEvent.click(row('music'), { detail: 1 })
      expect(opened).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens a job on a short click', async () => {
    page()
    await loaded()
    fireEvent.pointerDown(row('music'), { button: 0, pointerId: 1, pointerType: 'mouse' })
    fireEvent.pointerUp(document, { pointerId: 1, pointerType: 'mouse' })
    fireEvent.click(row('music'), { detail: 1 })
    expect(opened).toHaveBeenCalledWith('music')
  })
})

/** Lays an item out at a place in the list, since jsdom measures nothing. */
function placeAt(el: Element, top: number, height: number) {
  Object.defineProperty(el, 'offsetTop', { configurable: true, value: top })
  Object.defineProperty(el, 'offsetHeight', { configurable: true, value: height })
}
const item = (id: string) => document.querySelector(`[data-job="${id}"]`) as HTMLElement
/** The heading of the group a job stands in, or null for a job in none. */
function groupOf(id: string): string | null {
  const el = item(id)
  if (!el.classList.contains('glim-list-group-item')) return null
  let at = el.previousElementSibling
  while (at && !at.classList.contains('glim-list-group-head')) at = at.previousElementSibling
  return at?.getAttribute('data-job') ?? null
}
/** The heading of a group, the top of its card: the fold, how its jobs stand, More and Run group. */
const headOf = (group: string) => within(item(`group:${group}`))

/** Holds an item down until it lifts, carries it from one height to another and lets it go. */
function carry(from: HTMLElement, y0: number, y1: number) {
  vi.useFakeTimers()
  try {
    fireEvent.pointerDown(from, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: y0 })
    act(() => vi.advanceTimersByTime(300))
    fireEvent.pointerMove(document, { pointerId: 1, clientX: 10, clientY: y1 })
    fireEvent.pointerUp(document, { pointerId: 1 })
  } finally {
    vi.useRealTimers()
  }
}

describe('job groups', () => {
  const backup = { id: 'backup', name: 'Backup', color: 'teal' }
  const grouped = (jobs: RawJob[] = [{ ...pair()[0], group: 'backup' }, pair()[1]], groups: JobGroup[] = [backup]) => {
    config.mockImplementation(() => Promise.resolve({ jobs, groups }))
    page()
  }
  const both = [
    { id: 'backup', name: 'Backup' },
    { id: 'tunes', name: 'Tunes' },
  ]
  const twoGroups = () => grouped([{ ...pair()[0], group: 'backup' }, { ...pair()[1], group: 'tunes' }], both)
  const items = () => [...document.querySelectorAll('[data-job]')].map((n) => n.getAttribute('data-job'))

  it('puts the cards of the jobs without a group first and the jobs of a group under its heading', async () => {
    grouped()
    await screen.findByText('Backup')
    expect(items()).toEqual(['music', 'group:backup', 'photos'])
    expect(groupOf('music')).toBeNull()
    expect(groupOf('photos')).toBe('group:backup')
  })

  it("draws the list as GlimStone's grouped list once it has a group, and as it was without one", async () => {
    grouped()
    await screen.findByText('Backup')
    expect(item('music').parentElement?.classList.contains('glim-list-groups')).toBe(true)
    cleanup()
    config.mockImplementation(() => Promise.resolve({ jobs: pair() }))
    page()
    await loaded()
    expect(item('music').parentElement?.classList.contains('glim-list-groups')).toBe(false)
  })

  // jsdom lays nothing out, so the width rests on the one-line class of the
  // failure and on a column that its text cannot widen.
  it('keeps every card as wide as the list when one fails with a long line', async () => {
    config.mockImplementation(() => Promise.resolve({ jobs: [{ ...pair()[0], group: 'backup' }, pair()[1]], groups: [backup] }))
    page({ jobs: [job('photos', { recent: [ran('photos', 'x'.repeat(400))] }), job('music')] })
    await screen.findByText('Backup')
    const failure = within(row('photos')).getByTestId('job-failure')
    expect(failure.className.split(' ')).toEqual(expect.arrayContaining(['min-w-0', 'truncate']))
    expect(item('music').parentElement?.classList.contains('glim-list-groups')).toBe(true)
    const here = dirname(fileURLToPath(import.meta.url))
    const css = ['index.css', 'tokens.css'].map((f) => readFileSync(join(here, '..', f), 'utf8')).join('\n')
    expect(css).toMatch(/\.glim-list-groups\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/)
  })

  it('names a job in a group above its sides rather than in a notch of its own', async () => {
    grouped()
    await screen.findByText('Backup')
    expect(row('music').querySelector('.glim-notch-card h2')?.textContent).toBe('music')
    expect(row('photos').querySelector('.glim-notch-card h2')).toBeNull()
    expect(within(row('photos')).getByText('photos')).toBeTruthy()
  })

  it('draws a group as a card with its name in the notch and nothing on its edge', async () => {
    grouped()
    await screen.findByText('Backup')
    const head = item('group:backup')
    expect(head.classList.contains('glim-list-group-head')).toBe(true)
    expect(head.querySelector('.glim-list-group-name')?.textContent).toBe('Backup')
    expect(head.querySelector('.glim-list-group-name button')).toBeNull()
  })

  it('opens the card of a group with a line of the fold, how its jobs stand, More and Run group', async () => {
    grouped()
    await screen.findByText('Backup')
    const names = headOf('backup')
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim())
    expect(names).toEqual(['Fold Backup', 'More', 'Run group'])
    expect(item('group:backup').querySelector('.glim-list-group-state')?.textContent).toBe('1 of 1 fine')
  })

  it('keeps the card of a group without jobs, with a word on how to fill it', async () => {
    grouped([pair()[0], pair()[1]])
    await screen.findByText('Backup')
    expect(within(item('group:backup')).getByText(en['groups.emptyCard'])).toBeTruthy()
    expect(item('group:backup').querySelector('[data-testid="job-row"]')).toBeNull()
  })

  it('folds a group to its card and head line, and keeps it folded in this browser', async () => {
    grouped()
    await screen.findByText('Backup')
    const fold = headOf('backup').getByRole('button', { name: 'Fold Backup' })
    expect(fold.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(fold)
    expect(items()).toEqual(['music', 'group:backup'])
    expect(headOf('backup').getByRole('button', { name: 'Open Backup' }).getAttribute('aria-expanded')).toBe('false')
    expect(within(item('group:backup')).queryByText(en['groups.emptyCard'])).toBeNull()
    expect(JSON.parse(localStorage.getItem('arrowloop.foldedGroups') ?? '[]')).toEqual(['backup'])
  })

  it('moves a job into a group with Alt and an arrow key past the top of its card', async () => {
    grouped()
    await screen.findByText('Backup')
    fireEvent.keyDown(screen.getByRole('button', { name: 'music' }), { key: 'ArrowDown', altKey: true })
    expect(groupOf('music')).toBe('group:backup')
    await waitFor(() =>
      expect(saveGroups).toHaveBeenCalledWith(
        [backup],
        [
          { job: 'music', group: 'backup' },
          { job: 'photos', group: 'backup' },
        ],
      ),
    )
  })

  it('moves a job carried into the card of a group into that group, where it was let go', async () => {
    grouped()
    await screen.findByText('Backup')
    placeAt(item('music'), 0, 50)
    placeAt(item('group:backup'), 100, 120)
    placeAt(item('photos'), 130, 50)
    carry(item('music'), 25, 170)
    await waitFor(() =>
      expect(saveGroups).toHaveBeenCalledWith(
        [backup],
        [
          { job: 'photos', group: 'backup' },
          { job: 'music', group: 'backup' },
        ],
      ),
    )
  })

  it('takes a job out of its group when it is carried above the cards of the groups', async () => {
    grouped()
    await screen.findByText('Backup')
    placeAt(item('music'), 0, 50)
    placeAt(item('group:backup'), 100, 120)
    placeAt(item('photos'), 130, 50)
    carry(item('photos'), 155, 40)
    await waitFor(() =>
      expect(saveGroups).toHaveBeenCalledWith(
        [backup],
        [
          { job: 'photos', group: '' },
          { job: 'music', group: '' },
        ],
      ),
    )
  })

  it('moves a job from the card of one group to the card of another', async () => {
    twoGroups()
    await screen.findByText('Tunes')
    placeAt(item('group:backup'), 0, 100)
    placeAt(item('photos'), 30, 50)
    placeAt(item('group:tunes'), 150, 100)
    placeAt(item('music'), 180, 50)
    carry(item('photos'), 55, 200)
    await waitFor(() =>
      expect(saveGroups).toHaveBeenCalledWith(both, [
        { job: 'music', group: 'tunes' },
        { job: 'photos', group: 'tunes' },
      ]),
    )
  })

  it('moves a group by carrying its card past another', async () => {
    twoGroups()
    await screen.findByText('Tunes')
    placeAt(item('group:backup'), 0, 150)
    placeAt(item('photos'), 30, 50)
    placeAt(item('group:tunes'), 200, 100)
    placeAt(item('music'), 230, 50)
    carry(item('group:tunes'), 210, 10)
    await waitFor(() =>
      expect(saveGroups).toHaveBeenCalledWith([both[1], both[0]], [
        { job: 'music', group: 'tunes' },
        { job: 'photos', group: 'backup' },
      ]),
    )
  })

  it('opens a folded group a carried job rests on, and puts the job in it', async () => {
    grouped()
    fireEvent.click(await screen.findByRole('button', { name: 'Fold Backup' }))
    placeAt(item('music'), 0, 50)
    placeAt(item('group:backup'), 100, 60)
    vi.useFakeTimers()
    try {
      fireEvent.pointerDown(row('music'), { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: 25 })
      act(() => vi.advanceTimersByTime(300))
      fireEvent.pointerMove(document, { pointerId: 1, clientX: 10, clientY: 140 })
      expect(groupOf('music')).toBe('group:backup')
      act(() => vi.advanceTimersByTime(500))
      expect(items()).toEqual(['group:backup', 'photos', 'music'])
      fireEvent.pointerUp(document, { pointerId: 1 })
    } finally {
      vi.useRealTimers()
    }
    await waitFor(() =>
      expect(saveGroups).toHaveBeenCalledWith(
        [backup],
        [
          { job: 'photos', group: 'backup' },
          { job: 'music', group: 'backup' },
        ],
      ),
    )
  })

  it('moves a group with its menu', async () => {
    twoGroups()
    await screen.findByText('Tunes')
    fireEvent.click(headOf('tunes').getByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Move up' }))
    expect(items()).toEqual(['group:tunes', 'music', 'group:backup', 'photos'])
    await waitFor(() =>
      expect(saveGroups).toHaveBeenCalledWith([both[1], both[0]], [
        { job: 'music', group: 'tunes' },
        { job: 'photos', group: 'backup' },
      ]),
    )
  })

  it('says why a group stays put when its menu moves it in a sorted list', async () => {
    localStorage.setItem('arrowloop.jobList', JSON.stringify({ sort: 'lastRun', filter: { text: '', color: '' } }))
    twoGroups()
    await screen.findByText('Tunes')
    fireEvent.click(headOf('tunes').getByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Move up' }))
    expect(await screen.findByText(/^Sorted: Last run\. Choose Manual order under Sort/)).toBeTruthy()
    expect(saveGroups).not.toHaveBeenCalled()
  })

  it('moves a group with Alt and an arrow key on its head line, and a job inside it on its own card', async () => {
    twoGroups()
    await screen.findByText('Tunes')
    fireEvent.keyDown(headOf('tunes').getByRole('button', { name: 'Run group' }), { key: 'ArrowUp', altKey: true })
    expect(items()).toEqual(['group:tunes', 'music', 'group:backup', 'photos'])
    fireEvent.keyDown(screen.getByRole('button', { name: 'photos' }), { key: 'ArrowUp', altKey: true })
    expect(items()).toEqual(['group:tunes', 'music', 'photos', 'group:backup'])
  })

  it('colours the notch of a group and of its jobs in the colour asked for, with the rainbow look off too', async () => {
    grouped()
    await screen.findByText('Backup')
    for (const id of ['group:backup', 'photos']) {
      expect(item(id).classList.contains('glim-hue-own')).toBe(true)
      expect(item(id).style.getPropertyValue('--item-hue')).toBe('var(--rb-4)')
    }
    expect(item('music').classList.contains('glim-hue-own')).toBe(false)
  })

  it('runs a group from its head line', async () => {
    grouped()
    await screen.findByText('Backup')
    fireEvent.click(headOf('backup').getByRole('button', { name: 'Run group' }))
    await waitFor(() => expect(runGroup).toHaveBeenCalledWith('backup'))
  })

  it('changes and deletes a group from its menu', async () => {
    grouped()
    await screen.findByText('Backup')
    fireEvent.click(headOf('backup').getByRole('button', { name: 'More' }))
    const menu = within(await screen.findByRole('menu'))
    expect(menu.getByRole('menuitem', { name: 'Edit group' })).toBeTruthy()
    expect(menu.getByRole('menuitem', { name: 'Delete group' })).toBeTruthy()
  })

  it('deletes a group on the second press of its menu row', async () => {
    grouped()
    await screen.findByText('Backup')
    fireEvent.click(headOf('backup').getByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Delete group' }))
    expect(saveGroups).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('menuitem', { name: /^Really delete/ }))
    await waitFor(() => expect(saveGroups).toHaveBeenCalledOnce())
  })

  it('offers the groups in the job window', async () => {
    grouped()
    await screen.findByText('Backup')
    fireEvent.click((await more('music')).getByRole('menuitem', { name: 'Edit' }))
    fireEvent.click(await screen.findByRole('combobox', { name: 'Group' }))
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['No group', 'Backup', 'New group'])
  })

  it('makes a new group from the job window and puts the job in it', async () => {
    grouped()
    await screen.findByText('Backup')
    fireEvent.click((await more('music')).getByRole('menuitem', { name: 'Edit' }))
    fireEvent.click(await screen.findByRole('combobox', { name: 'Group' }))
    fireEvent.click(await screen.findByRole('option', { name: 'New group' }))
    const window = await screen.findByRole('dialog', { name: 'New group' })
    fireEvent.change(within(window).getByRole('textbox', { name: 'Name' }), { target: { value: 'Photos' } })
    fireEvent.click(within(window).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(saveGroups).toHaveBeenCalledWith([backup, expect.objectContaining({ name: 'Photos' })], []),
    )
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New group' })).toBeNull())
    expect(screen.getByRole('combobox', { name: 'Group' }).textContent).toContain('Photos')
  })
})

describe('filtering and sorting the list', () => {
  const sortBy = (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Sort' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Sort' })).getByRole('radio', { name }))
  }
  const filterBy = (text: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
    fireEvent.change(within(screen.getByRole('dialog', { name: 'Filter' })).getByRole('textbox', { name: 'Name contains' }), {
      target: { value: text },
    })
  }

  it('keeps Filter and Sort in the corner at the bottom, beside More', async () => {
    page()
    await loaded()
    const corner = within(screen.getByTestId('page-actions'))
    expect(corner.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim())).toEqual([
      'Filter',
      'Sort',
      'More',
      'Add a job',
    ])
  })

  it('orders the jobs by name and keeps the order in this browser', async () => {
    page()
    await loaded()
    sortBy('Name A to Z')
    expect(shownOrder()).toEqual(['music', 'photos'])
    expect(JSON.parse(localStorage.getItem('arrowloop.jobList') ?? '{}')).toMatchObject({ sort: 'name' })
  })

  it('puts the job that ran last first', async () => {
    page({ jobs: [job('photos'), job('music', { recent: [{ ...ran('music'), Finished: '2027-03-02T03:00:00Z' }] })] })
    await loaded()
    sortBy('Last run')
    expect(shownOrder()).toEqual(['music', 'photos'])
  })

  it('shows only the jobs whose name holds the text', async () => {
    page()
    await loaded()
    filterBy('PHO')
    expect(shownOrder()).toEqual(['photos'])
    expect(screen.getByText('Filtered')).toBeTruthy()
  })

  it('says when the filter hides every job and shows them all again from there', async () => {
    page()
    await loaded()
    filterBy('zzz')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryAllByTestId('job-row')).toHaveLength(0)
    expect(screen.getByText(en['list.noneShown'])).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Show everything' })[0]!)
    expect(shownOrder()).toEqual(['photos', 'music'])
  })

  it('shows a group in the colour asked for, with its jobs', async () => {
    config.mockImplementation(() =>
      Promise.resolve({
        jobs: [{ ...pair()[0], group: 'backup' }, pair()[1]],
        groups: [{ id: 'backup', name: 'Backup', color: 'teal' }],
      }),
    )
    page()
    await screen.findByText('Backup')
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
    const colors = within(screen.getByRole('radiogroup', { name: 'Colour' }))
    fireEvent.click(colors.getByRole('radio', { name: 'Teal' }))
    expect([...document.querySelectorAll('[data-job]')].map((n) => n.getAttribute('data-job'))).toEqual(['group:backup', 'photos'])
    // The chosen colour pressed again shows every colour.
    fireEvent.click(colors.getByRole('radio', { name: 'Teal' }))
    expect(colors.getAllByRole('radio').filter((r) => r.getAttribute('aria-checked') === 'true')).toEqual([])
    expect(screen.queryByText('Filtered')).toBeNull()
  })

  it('offers only the colours the jobs and groups wear, a mixed one among them', async () => {
    config.mockImplementation(() =>
      Promise.resolve({
        jobs: [{ ...pair()[0], group: 'backup' }, { ...pair()[1], color: '#AABBCC' }],
        groups: [{ id: 'backup', name: 'Backup', color: 'teal' }],
      }),
    )
    page()
    await screen.findByText('Backup')
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
    const colors = within(screen.getByRole('radiogroup', { name: 'Colour' }))
    expect(colors.getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual(['Teal', 'Own colour #aabbcc'])
    fireEvent.click(colors.getByRole('radio', { name: 'Own colour #aabbcc' }))
    expect(shownOrder()).toEqual(['music'])
  })

  it('lists the orders without a heading over them', async () => {
    page()
    await loaded()
    fireEvent.click(screen.getByRole('button', { name: 'Sort' }))
    expect(within(screen.getByRole('dialog', { name: 'Sort' })).queryByText('Order')).toBeNull()
  })

  it('keeps the Sort panel as narrow as its orders', async () => {
    page()
    await loaded()
    fireEvent.click(screen.getByRole('button', { name: 'Sort' }))
    expect(screen.getByRole('dialog', { name: 'Sort' }).style.maxWidth).toContain('16rem')
  })

  it('rings only the chosen colour', async () => {
    config.mockImplementation(() =>
      Promise.resolve({ jobs: [{ ...pair()[0], color: 'teal' }, { ...pair()[1], color: 'red' }] }),
    )
    page()
    await loaded()
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
    const colors = within(screen.getByRole('radiogroup', { name: 'Colour' }))
    fireEvent.click(colors.getByRole('radio', { name: 'Teal' }))
    expect(colors.getByRole('radio', { name: 'Red' }).style.borderColor).toBe('transparent')
    expect(colors.getByRole('radio', { name: 'Teal' }).style.borderColor).not.toBe('transparent')
  })

  it('says why a held job stays put in a sorted list, and opens nothing', async () => {
    localStorage.setItem('arrowloop.jobList', JSON.stringify({ sort: 'lastRun', filter: { text: '', color: '' } }))
    page()
    await loaded()
    vi.useFakeTimers()
    try {
      fireEvent.pointerDown(row('music'), { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: 10 })
      act(() => vi.advanceTimersByTime(300))
      expect(row('music').className).not.toContain('glim-drag-lift')
      fireEvent.pointerUp(document, { pointerId: 1, pointerType: 'mouse' })
      fireEvent.click(row('music'), { detail: 1 })
    } finally {
      vi.useRealTimers()
    }
    expect(opened).not.toHaveBeenCalled()
    expect(screen.getByText(/^Sorted: Last run\. Choose Manual order under Sort/)).toBeTruthy()
  })

  it('turns the moves off while a filter is on, and says how to get them back', async () => {
    page()
    await loaded()
    filterBy('s')
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.keyDown(screen.getByRole('button', { name: 'music' }), { key: 'ArrowUp', altKey: true })
    expect(orderJobs).not.toHaveBeenCalled()
    expect(screen.getByText(/^A filter hides some jobs/)).toBeTruthy()
    const menu = await more('photos')
    expect((menu.getByRole('menuitem', { name: 'Move down' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('the compact view', () => {
  // Chosen under Settings, Look, which keeps it in this browser.
  const compact = async () => {
    localStorage.setItem('arrowloop.jobView', JSON.stringify('compact'))
    page()
    await screen.findAllByTestId('job-row')
  }

  it('shows one row per job with its status, More and Run now, and no card', async () => {
    await compact()
    const rows = screen.getAllByTestId('job-row')
    expect(rows).toHaveLength(2)
    expect(document.querySelectorAll('[data-testid="job-row"] .glim-notch-card')).toHaveLength(0)
    const actions = within(row('photos')).getByTestId('job-actions')
    expect(within(actions).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['More', 'Run now'])
    expect(within(row('photos')).getByTestId('job-status')).toBeTruthy()
  })

  it('opens the job from its row', async () => {
    await compact()
    fireEvent.click(row('music'))
    expect(opened).toHaveBeenCalledWith('music')
  })

  it('keeps Pause in More', async () => {
    await compact()
    expect((await more('photos')).getByRole('menuitem', { name: 'Pause' })).toBeTruthy()
  })

  it('moves a job with the keyboard as the cards do', async () => {
    await compact()
    fireEvent.keyDown(screen.getByRole('button', { name: 'music' }), { key: 'ArrowUp', altKey: true })
    expect(shownOrder()).toEqual(['music', 'photos'])
  })

  it('says under the name why the last run failed', async () => {
    localStorage.setItem('arrowloop.jobView', JSON.stringify('compact'))
    page({ jobs: [job('photos', { recent: [ran('photos', 'boom')] }), job('music')] })
    const why = await within(row('photos')).findByTestId('job-failure')
    expect(why.textContent).toBe(`${en['failure.engineSaid']} boom`)
    expect(why.getAttribute('data-tip')).toBe(why.textContent)
    expect(within(row('music')).queryByTestId('job-failure')).toBeNull()
  })

  it('leaves the switch to Settings, Look', async () => {
    page()
    await screen.findAllByTestId('job-row')
    expect(screen.queryByRole('tab', { name: 'Compact' })).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Cards' })).toBeNull()
  })
})

describe('the view the layout brings', () => {
  afterEach(() => document.documentElement.removeAttribute('data-layout'))
  const cards = () => document.querySelectorAll('[data-testid="job-row"] .glim-notch-card').length

  it('is the cards with cards', async () => {
    page()
    await loaded()
    expect(cards()).toBe(2)
  })

  it('is the compact rows without cards', async () => {
    document.documentElement.setAttribute('data-layout', 'flat')
    page()
    await loaded()
    expect(screen.getAllByTestId('job-row')).toHaveLength(2)
    expect(cards()).toBe(0)
  })

  it('draws each compact row as a card the layout can take the surface from, lit whole under the pointer', async () => {
    document.documentElement.setAttribute('data-layout', 'flat')
    page()
    await loaded()
    for (const row of screen.getAllByTestId('job-row')) {
      expect(row.classList.contains('glim-card')).toBe(true)
      expect(row.className).toContain('hover:bg-hover')
      expect(row.className).not.toMatch(/(^|\s)bg-stone-surface(\s|$)/)
    }
  })

  it('gives way to the view chosen under Settings, Look', async () => {
    document.documentElement.setAttribute('data-layout', 'flat')
    localStorage.setItem('arrowloop.jobView', JSON.stringify('cards'))
    page()
    await loaded()
    expect(cards()).toBe(2)
  })
})

describe('a job card', () => {
  it('keeps More and one quiet action in view, and opens the job anywhere else', async () => {
    page()
    await loaded()
    const photos = row('photos')
    const actions = within(photos).getByTestId('job-actions')
    expect(within(actions).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['More', 'Run now'])

    fireEvent.click(photos)
    expect(opened).toHaveBeenCalledWith('photos')
    opened.mockClear()
    fireEvent.click(within(actions).getByRole('button', { name: 'Run now' }))
    expect(opened).not.toHaveBeenCalled()
    expect(run).toHaveBeenCalledWith('photos')
  })

  it('offers Resume in More for a paused job', async () => {
    page({ jobs: [job('photos', { disabled: true }), job('music')] })
    expect((await more('photos')).getByRole('menuitem', { name: 'Resume' })).toBeTruthy()
  })

  it('names the job in a button the keyboard reaches first, which opens it once', async () => {
    page()
    await loaded()
    const name = within(row('photos')).getAllByRole('button')[0]!
    expect(name).toBe(screen.getByRole('button', { name: 'photos' }))
    fireEvent.click(name)
    expect(opened).toHaveBeenCalledOnce()
    expect(opened).toHaveBeenCalledWith('photos')
  })

  it('names a draft in a button that opens it in the editor', async () => {
    config.mockImplementation(() => Promise.resolve({ jobs: [...pair(), { name: 'draft', left: '', right: '' }] }))
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'draft' }))
    expect(await screen.findByRole('dialog')).toBeTruthy()
  })

  it('offers in More Pause, what the job page offers and the two moves, without opening the job', async () => {
    page()
    const items = (await more('photos')).getAllByRole('menuitem')
    expect(items.map((i) => i.textContent?.trim())).toEqual([
      'Pause', 'Edit', 'Duplicate', 'Run log', 'Preview', 'Check this job', 'Find duplicates', "Open this job's trash", 'Start over', 'Delete', 'Move up', 'Move down',
    ])
    expect(opened).not.toHaveBeenCalled()
  })

  it('edits a job from its card in a window on the jobs page', async () => {
    page()
    await loaded()
    fireEvent.click(within(row('photos')).getByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Edit' }))
    expect(await screen.findByRole('dialog', { name: 'Edit photos' })).toBeTruthy()
    expect(opened).not.toHaveBeenCalled()
  })

  it('removes only that job from its card, after asking', async () => {
    page()
    await loaded()
    fireEvent.click(within(row('photos')).getByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Delete' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete it' }))
    fireEvent.click(screen.getByRole('button', { name: /^Really / }))
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
    expect(saveConfig.mock.calls[0][0]).toEqual([pair()[1]])
  })

  it('opens the job page at its check card for Check this job', async () => {
    page()
    await loaded()
    fireEvent.click(within(row('photos')).getByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Check this job' }))
    expect(window.location.pathname + window.location.search).toBe('/jobs/photos?card=check')
    window.history.replaceState(null, '', '/')
  })

  it("leads to the job's trash from its card", async () => {
    page()
    await loaded()
    fireEvent.click(within(row('photos')).getByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: "Open this job's trash" }))
    expect(went).toHaveBeenLastCalledWith({ tab: 'trash', job: 'photos' })
  })

  it('marks a run that worked with the quiet dot and draws no strip of past runs', async () => {
    page()
    const photos = row('photos')
    expect(within(photos).getByTestId('job-status').querySelector('.bg-statusOkSolid')).toBeTruthy()
    expect(within(photos).queryByRole('img', { name: /Last runs/ })).toBeNull()
    expect(within(photos).queryByText('Failed')).toBeNull()
  })

  it('names a held run in the warn colour instead of the synced dot', async () => {
    const held: Finding = {
      id: 'f1', job: 'music', kind: 'delete', severity: 'critical', held: true, since: '', seen: '', open: true,
    }
    page({ findings: [held] })
    const status = within(row('music')).getByTestId('job-status')
    expect(status.textContent).toBe('Held')
    const badge = within(status).getByText('Held')
    expect(badge.className).toContain('glim-badge--warn')
    expect(status.querySelector('.bg-statusOkSolid')).toBeNull()
    fireEvent.click(badge)
    expect(went).toHaveBeenLastCalledWith({ tab: 'anomalies', job: 'music', finding: 'f1' })
    expect(opened).not.toHaveBeenCalled()
  })

  it('leads a held run to its job while the anomaly notes are off', async () => {
    const held: Finding = {
      id: 'f1', job: 'music', kind: 'delete', severity: 'critical', held: true, since: '', seen: '', open: true,
    }
    followSettings({ anomalies: { off: true } })
    render(
      <ToastProvider>
        <GoTo.Provider value={went}>
          <OpenJob.Provider value={opened}>
            <LiveJobs.Provider value={{ jobs: [], findings: [held], conflicted: [], progress: {}, speeds: {}, moving: {}, onSaved: () => {} }}>
              <Jobs jobs={[job('music')]} findings={[held]} progress={{}} onSaved={() => undefined} />
            </LiveJobs.Provider>
          </OpenJob.Provider>
        </GoTo.Provider>
      </ToastProvider>,
    )
    fireEvent.click(within(row('music')).getByText('Held'))
    expect(went).toHaveBeenLastCalledWith({ tab: 'jobs', job: 'music' })
    expect(screen.queryByRole('dialog')).toBeNull()
    followSettings({})
  })

  it('names a waiting conflict in the warn colour and leads to it, not to the job', async () => {
    page({ conflicts: [{ job: 'photos' }] })
    const status = within(row('photos')).getByTestId('job-status')
    expect(status.textContent).toBe('Conflict waiting')
    const badge = within(status).getByText('Conflict waiting')
    expect(badge.className).toContain('glim-badge--warn')
    expect(status.querySelector('.bg-statusOkSolid')).toBeNull()
    expect(within(row('music')).getByTestId('job-status').querySelector('.bg-statusOkSolid')).toBeTruthy()
    fireEvent.click(badge)
    expect(went).toHaveBeenLastCalledWith({ tab: 'conflicts', job: 'photos' })
    expect(opened).not.toHaveBeenCalled()
  })

  it('shows a run that left files for the next one as synced', async () => {
    page({ jobs: [job('photos', { recent: [{ ...ran('photos'), Skipped: 2 }] }), job('music')] })
    const status = within(row('photos')).getByTestId('job-status')
    expect(status.textContent).not.toBe('Needs a look')
    expect(status.querySelector('.bg-statusOkSolid')).toBeTruthy()
  })

  it('gives a job a note speaks of no synced dot, and leads to the note', async () => {
    const note: Finding = {
      id: 'n1', job: 'music', kind: 'overdue', severity: 'warning', held: false, since: '', seen: '', open: true,
    }
    page({ findings: [note] })
    const status = within(row('music')).getByTestId('job-status')
    expect(status.querySelector('.bg-statusOkSolid')).toBeNull()
    fireEvent.click(within(status).getByText('Needs a look'))
    expect(went).toHaveBeenLastCalledWith({ tab: 'anomalies', job: 'music', finding: 'n1' })
  })

  it('says a job failed by its own last run', async () => {
    page({ jobs: [job('photos', { recent: [ran('photos', 'boom'), ran('photos')] })] })
    expect(within(row('photos')).getByText('Failed')).toBeTruthy()
  })

  it('says under a failed job why its last run failed, with the whole sentence on hover', async () => {
    const refused = { ...ran('photos', 'x509: certificate signed by unknown authority'), Failure: { code: 'certificateUntrusted' } }
    page({ jobs: [job('photos', { recent: [refused] }), job('music')] })
    const why = within(row('photos')).getByTestId('job-failure')
    expect(why.textContent).toBe(en['failure.certificateUntrusted'])
    expect(why.getAttribute('data-tip')).toBe(en['failure.certificateUntrusted'])
    expect(why.className).toContain('text-statusFail')
    expect(within(row('music')).queryByTestId('job-failure')).toBeNull()
  })

  it("says a VPN that did not come up in the reader's words, with the provider's own on hover", async () => {
    const output = 'WireGuard: vpn: resolve vpn.example.net: no such host'
    const down = {
      ...ran('photos', `the VPN did not come up, so the run did not start: ${output}`),
      Failure: { code: 'vpnDown', params: { output } },
    }
    page({ jobs: [job('photos', { recent: [down] })] })
    const why = within(row('photos')).getByTestId('job-failure')
    expect(why.textContent).toBe(en['failure.vpnDown'])
    expect(why.getAttribute('data-tip')).toBe(`${en['failure.vpnDown']} ${output}`)
  })

  it('names the target a job could not reach, on the row and on Run now', async () => {
    const off = { ...ran('photos', 'no answer within 30s'), Failure: { code: 'unreachable', params: { side: 'right' } } }
    page({ jobs: [job('photos', { left: 'D:/photos', right: 'nas:photos', recent: [off] })] })
    const said = en['job.unreached'].replace('{target}', 'nas')
    expect(within(row('photos')).getByTestId('job-failure').textContent).toBe(said)
  })

  it('says nothing of a failure the last run put right', async () => {
    page({ jobs: [job('photos', { recent: [ran('photos'), ran('photos', 'boom')] })] })
    await loaded()
    expect(within(row('photos')).queryByTestId('job-failure')).toBeNull()
  })

  it('offers cancel instead of run while the job runs', async () => {
    page({ jobs: [job('photos', { running: true })] })
    expect(within(row('photos')).getByRole('button', { name: 'Cancel the run' })).toBeTruthy()
    expect(within(row('photos')).queryByRole('button', { name: 'Run now' })).toBeNull()
  })

  it('says why a run could not be started', async () => {
    run.mockImplementationOnce(() => Promise.reject(new Error('this interface is password protected, log in first')))
    page()
    fireEvent.click(within(row('photos')).getByRole('button', { name: 'Run now' }))
    expect(await screen.findByText('this interface is password protected, log in first')).toBeTruthy()
  })

  it('writes only the paused job', async () => {
    page()
    fireEvent.click((await more('music')).getByRole('menuitem', { name: 'Pause' }))
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
    const written = saveConfig.mock.calls[0][0]
    expect(written.find((j) => j.name === 'music')?.disabled).toBe(true)
    expect(written.find((j) => j.name === 'photos')?.disabled).toBeUndefined()
  })

  it('holds Pause while a write is under way', async () => {
    saveConfig.mockImplementation(() => new Promise(() => undefined))
    page()
    fireEvent.click((await more('photos')).getByRole('menuitem', { name: 'Pause' }))
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
    expect(((await more('music')).getByRole('menuitem', { name: 'Pause' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('a job card in a narrow window', () => {
  const plain = window.matchMedia
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: query === NARROW_QUERY,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia
  })
  afterEach(() => {
    window.matchMedia = plain
  })

  // The folder on one side can be called like the job, so the name alone does not find the card.
  const card = () => screen.getByTestId('job-row')

  it('reads as on the phone: the name, how the job stands, its places, its times and the buttons last', async () => {
    page({ jobs: [job('photos', { schedule: '0 3 * * *' })] })
    await loaded()
    const inCard = within(card())
    const parts = [
      inCard.getAllByText('photos')[0],
      inCard.getByTestId('job-status'),
      inCard.getAllByTestId('job-place')[0],
      inCard.getByTestId('job-times'),
      inCard.getByTestId('job-actions'),
    ]
    for (const [i, part] of parts.slice(1).entries()) {
      expect(parts[i].compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('keeps the last runs on the line of its name, and says how the job stands under it', async () => {
    page({ jobs: [job('photos')] })
    await loaded()
    const inCard = within(card())
    const status = inCard.getByTestId('job-status')
    const strip = inCard.getByRole('img', { name: /last ten runs/ })
    const line = inCard.getByTestId('job-head')
    expect(line.textContent).toContain('photos')
    expect(line.contains(strip)).toBe(true)
    expect(line.contains(status)).toBe(false)
    expect(line.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows how far a run is under its places, with the count and the speed below the bar', async () => {
    page({
      jobs: [job('photos', { running: true })],
      progress: { photos: { job: 'photos', phase: 'progress', kind: 'copy', done: 1, total: 4 } },
      speeds: { photos: 11 * 1024 * 1024 },
    })
    await loaded()
    const inCard = within(card())
    expect(inCard.getByTestId('job-status').textContent).toBe('Running')
    const progress = inCard.getByTestId('job-progress')
    expect(within(progress).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25')
    expect(progress.textContent).toMatch(/1 of 4 · 25\s?% · 11 MB\/s$/)
    expect(inCard.getAllByTestId('job-place')[1].compareDocumentPosition(progress) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(progress.compareDocumentPosition(inCard.getByTestId('job-times')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('says a run waits its turn while another one works', async () => {
    page({ jobs: [job('photos', { running: true, queued: true })] })
    await loaded()
    expect(within(card()).getByTestId('job-progress').textContent).toBe('Waiting for another job to finish.')
  })

  it('says why the last run failed above the places', async () => {
    page({ jobs: [job('photos', { recent: [ran('photos', 'boom')] })] })
    await loaded()
    const inCard = within(card())
    expect(inCard.getByTestId('job-failure').compareDocumentPosition(inCard.getAllByTestId('job-place')[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('the list by instance', () => {
  const cellar: OtherInstance = {
    id: 'c'.repeat(40),
    name: 'Cellar',
    deployment: 'container',
    state: 'ok',
    jobs: [job('notes', { schedule: '@daily' })],
  }
  const listView = () => localStorage.setItem('arrowloop.jobView', JSON.stringify('list'))

  it('keeps the familiar cards while no other instance is connected', async () => {
    listView()
    instances.mockImplementation(() => Promise.resolve([{ ...cellar, state: 'away', jobs: undefined }]))
    page()
    await loaded()
    await waitFor(() => expect(instances).toHaveBeenCalled())
    expect(screen.queryByRole('grid')).toBeNull()
    expect(screen.getAllByTestId('job-row')).toHaveLength(2)
  })

  it('puts every job under column heads, a section per instance', async () => {
    listView()
    instances.mockImplementation(() => Promise.resolve([cellar]))
    page()
    const grid = await screen.findByRole('grid', { name: 'Jobs' })
    expect(within(grid).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Job', 'Schedule', 'Last run', ''])
    expect(within(grid).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['This instance', 'Cellar'])
    expect(screen.queryAllByTestId('job-row')).toHaveLength(0)
  })

  it('runs a job of the other instance there, and one of this instance here', async () => {
    listView()
    instances.mockImplementation(() => Promise.resolve([cellar]))
    page()
    const grid = await screen.findByRole('grid', { name: 'Jobs' })
    const line = (name: string) => within(grid).getByText(name).closest('tr') as HTMLElement
    fireEvent.click(within(line('notes')).getByRole('button', { name: 'Run now' }))
    await waitFor(() => expect(runOnInstance).toHaveBeenCalledWith('c'.repeat(40), 'notes'))
    fireEvent.click(within(line('photos')).getByRole('button', { name: 'Run now' }))
    await waitFor(() => expect(run).toHaveBeenCalledWith('photos'))
  })

  it('puts More before Run now on a job of the other instance', async () => {
    listView()
    instances.mockImplementation(() => Promise.resolve([cellar]))
    page()
    const grid = await screen.findByRole('grid', { name: 'Jobs' })
    const notes = within(grid).getByText('notes').closest('tr') as HTMLElement
    const actions = within(notes).getByTestId('job-actions')
    expect(within(actions).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['More', 'Run now'])
  })

  it('opens a job of this instance from its row', async () => {
    listView()
    instances.mockImplementation(() => Promise.resolve([cellar]))
    page()
    const grid = await screen.findByRole('grid', { name: 'Jobs' })
    fireEvent.doubleClick(within(grid).getByText('music').closest('tr')!)
    expect(opened).toHaveBeenCalledWith('music')
  })
})

describe('adding a job', () => {
  const open = async () => {
    page()
    const add = await screen.findByRole('button', { name: 'Add a job' })
    await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(add)
    return screen.findByRole('dialog', { name: 'New job' })
  }

  it('opens on what happens, and saves the values the engine gives a new job', async () => {
    settings.mockImplementation(() =>
      Promise.resolve({ newJob: { direction: 'both', mode: 'sync', schedule: '', quietPeriod: '5s', transfers: 4, brakePercent: 50, emptyDirs: false } }),
    )
    const window = await open()
    expect(within(window).getByRole('tab', { selected: true, name: /^What happens/ })).toBeTruthy()
    fireEvent.click(within(window).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
    expect(saveConfig.mock.calls[0][0].at(-1)).toMatchObject({ direction: 'both', mode: 'sync', schedule: '', quietPeriod: '5s', transfers: 4, brakePercent: 50, emptyDirs: false })
    settings.mockImplementation(() => Promise.resolve({}))
  })

  it('names the job above its two sides', async () => {
    const window = await open()
    const left = within(window).getByRole('textbox', { name: 'Left side' })
    const name = within(window).getByRole('textbox', { name: en['edit.name'] })
    expect(name.compareDocumentPosition(left) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('takes its name from the folder chosen for it, until a name of its own is typed', async () => {
    const window = await open()
    fireEvent.change(within(window).getByRole('textbox', { name: 'Left side' }), { target: { value: '/mnt/user/Pictures' } })
    expect(within(window).getByDisplayValue('Pictures')).toBeTruthy()
    fireEvent.change(within(window).getByDisplayValue('Pictures'), { target: { value: 'holidays' } })
    fireEvent.change(within(window).getByRole('textbox', { name: 'Right side' }), { target: { value: 'nas:Camera' } })
    expect(within(window).getByDisplayValue('holidays')).toBeTruthy()
    expect(within(window).queryByDisplayValue('Camera')).toBeNull()
  })

  it.each([true, false])('starts with the network limits all jobs share where the engine runs on a phone: %s', async (onPhone) => {
    phone = onPhone
    config.mockImplementation(() => Promise.resolve({ jobs: pair().map((j) => ({ ...j, noMobile: true })) }))
    const window = await open()
    fireEvent.click(within(window).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
    expect(saveConfig.mock.calls[0][0].at(-1)?.noMobile).toBe(onPhone ? true : undefined)
    phone = false
  })

  it('keeps a record of its own under a name another job had before', async () => {
    config.mockImplementation(() => Promise.resolve({ jobs: [...pair(), { name: 'renamed', left: '/a', right: '/b', state: 'state/holidays.db' }] }))
    const window = await open()
    fireEvent.change(within(window).getByRole('textbox', { name: en['edit.name'] }), { target: { value: 'holidays' } })
    fireEvent.click(within(window).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
    expect(saveConfig.mock.calls[0][0].at(-1)).toMatchObject({ name: 'holidays', state: 'state/holidays-2.db' })
  })

  it('is the one filled button on the page', async () => {
    page()
    const add = await screen.findByRole('button', { name: 'Add a job' })
    await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false))
    expect(add.closest('[data-testid="page-actions"]')).toBeTruthy()
    const filled = screen.getAllByRole('button').filter((b) => b.className.split(' ').includes('glim-btn--accent'))
    expect(filled).toEqual([add])
  })

  it('waits until the job list has loaded', async () => {
    config.mockImplementation(() => new Promise(() => undefined))
    page()
    const add = await screen.findByRole('button', { name: 'Add a job' })
    expect((add as HTMLButtonElement).disabled).toBe(true)
  })

  it('opens the editor in a window, and Cancel drops the new job unsaved', async () => {
    page()
    const add = await screen.findByRole('button', { name: 'Add a job' })
    await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(add)
    const window = await screen.findByRole('dialog', { name: 'New job' })
    expect(within(window).getByDisplayValue('new-job')).toBeTruthy()
    fireEvent.click(within(window).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByText('new-job')).toBeNull()
    expect(saveConfig).not.toHaveBeenCalled()
  })

  it('saves the new job from the window', async () => {
    page()
    const add = await screen.findByRole('button', { name: 'Add a job' })
    await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(add)
    const window = await screen.findByRole('dialog', { name: 'New job' })
    fireEvent.click(within(window).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
    expect(saveConfig.mock.calls[0][0].map((j) => j.name)).toEqual(['photos', 'music', 'new-job'])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

describe('the More menu beside Add a job', () => {
  it('runs every job that is ready, and only those', async () => {
    page({ jobs: [job('photos'), job('music', { disabled: true })] })
    fireEvent.click(within(screen.getByTestId('page-actions')).getByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Run all' }))
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1))
    expect(run).toHaveBeenCalledWith('photos')
  })
})

describe('Run now on the Jobs page', () => {
  it('asks for the jobs again once the engine has taken the run', async () => {
    page()
    await screen.findByText('photos')
    saved.mockClear()
    fireEvent.click(screen.getAllByRole('button', { name: 'Run now' })[0])
    await waitFor(() => expect(run).toHaveBeenCalledWith('photos'))
    await waitFor(() => expect(saved).toHaveBeenCalled())
  })

  it('asks for the jobs again after Run all', async () => {
    page()
    await screen.findByText('photos')
    saved.mockClear()
    fireEvent.click(within(screen.getByTestId('page-actions')).getByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Run all' }))
    await waitFor(() => expect(saved).toHaveBeenCalled())
  })
})

describe('a job whose sides clash', () => {
  /** Opens the job in its window and presses Save. */
  async function saveWith(left: string, right: string) {
    config.mockImplementation(() => Promise.resolve({ jobs: [{ name: 'photos', left, right, state: 'state/photos.db' }] }))
    page({ jobs: [job('photos', { left, right })] })
    await loaded()
    fireEvent.click(within(row('photos')).getByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit photos' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    return dialog
  }

  /** The line a side's field is described by, which is where its problem is said. */
  function said(dialog: HTMLElement, side: string) {
    const id = within(dialog).getByRole('textbox', { name: side }).getAttribute('aria-describedby')
    return id ? document.getElementById(id)?.textContent : undefined
  }

  it('says at the inner side that it lies inside the other, and sends nothing', async () => {
    const dialog = await saveWith('D:\\Photos', 'd:/photos/2026/')
    expect(said(dialog, 'Right side')).toBe(en['edit.nestedSides'].replace('{folder}', '2026'))
    expect(saveConfig).not.toHaveBeenCalled()
  })

  it('says at the right side that both sides are one place', async () => {
    const dialog = await saveWith('nas:photos', 'nas:photos/')
    expect(said(dialog, 'Right side')).toBe(en['edit.sameSides'])
    expect(saveConfig).not.toHaveBeenCalled()
  })

  it('lets two folders that only begin alike through', async () => {
    await saveWith('/mnt/user/photos', '/mnt/user/photos-backup')
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
  })
})
