// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Finding } from '../lib/anomalies'
import type { Direction, Job, RawJob, Run, RunEvent } from '../lib/api'
import { GoTo } from '../lib/goTo'
import { en } from '../lib/i18n.data'
import { openJobCard } from '../lib/jobCards'
import { openPart } from '../lib/jobPartForTests'
import { LiveJobs } from '../lib/live'
import type { JobLearning } from '../lib/anomalies'
import type { FileCheckReport } from '../lib/fileCheck'
import { ToastProvider } from '../lib/toast'

const pair = (): RawJob[] => [
  { name: 'photos', left: 'D:/Photos', right: 'nas:photos', state: 'state/photos.db' },
  { name: 'music', left: 'D:/Music', right: 'nas:music', state: 'state/music.db' },
]
const config = vi.fn(() => Promise.resolve({ jobs: pair() }))
const saveConfig = vi.fn((jobs: RawJob[]) => Promise.resolve({ jobs }))
const forgetJobState = vi.fn((_name: string) => Promise.resolve({}))

const learning = vi.fn(() => Promise.resolve([] as JobLearning[]))
const checkJob = vi.fn((_name: string) => Promise.resolve({ ok: true, findings: [] }))
const fileCheck = vi.fn((_name: string): Promise<FileCheckReport> => Promise.resolve({ findings: [] }))
const acknowledgeAnomaly = vi.fn((_id: string) => Promise.resolve({ acknowledged: true }))
const log = vi.fn(() => Promise.resolve([] as unknown[]))
const history = vi.fn(() => Promise.resolve([] as Run[]))
const plan = vi.fn((_name: string) => new Promise(() => undefined))

vi.mock('../lib/api', () => ({
  api: {
    capabilities: () => Promise.resolve({ window: false, version: 'test' }),
    connect: () => Promise.resolve({ members: [], away: [] }),
    config: () => config(),
    saveConfig: (jobs: RawJob[]) => saveConfig(jobs),
    settings: () => Promise.resolve({}),
    learning: () => learning(),
    volumes: () => Promise.resolve({ volumes: [] }),
    remotes: () => Promise.resolve({ remotes: [], backends: [] }),
    history: () => history(),
    log: () => log(),
    runEntries: () => Promise.resolve([]),
    historyStats: () => Promise.reject(new Error('none')),
    forgetJobState: (name: string) => forgetJobState(name),
    checkJob: (name: string) => checkJob(name),
    fileCheck: (name: string) => fileCheck(name),
    acknowledgeAnomaly: (id: string) => acknowledgeAnomaly(id),
    plan: (name: string) => plan(name),
    watch: () => () => undefined,
    verifyJob: () => Promise.resolve({ findings: [], truncated: false }),
    run: () => Promise.resolve({}),
    stopJob: () => Promise.resolve({ stopped: true }),
  },
}))

const { JobPage } = await import('./JobPage')
const { followSettings } = await import('../lib/anomalyModule')

globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver
// jsdom does not lay out, so it has no scrolling to do either.
Element.prototype.scrollIntoView ??= () => undefined

const copied = { Run: 1, Job: 'photos', When: '2027-03-01T03:00:00Z', Seq: 0, Kind: 'copy', Side: 'right', Path: 'a/b.jpg', Note: '', Size: 18000 }

function job(name: string): Job {
  const raw = pair().find((j) => j.name === name)!
  return {
    name, left: raw.left!, right: raw.right!, direction: 'both', schedule: '', watch: false,
    disabled: false, running: false, lastSuccess: null, recent: [],
  }
}

const went = vi.fn((_place: unknown) => undefined)
const saved = vi.fn()

function page(name = 'photos', conflicted: string[] = [], findings: Finding[] = [], over: Partial<Job> = {}) {
  render(
    <ToastProvider>
      <GoTo.Provider value={went}>
        <LiveJobs.Provider
          value={{ jobs: [{ ...job('photos'), ...over }, job('music')], findings, conflicted, progress: {}, speeds: {}, moving: {}, onSaved: saved }}
        >
          <JobPage name={name} />
        </LiveJobs.Provider>
      </GoTo.Provider>
    </ToastProvider>,
  )
}

async function openEditor() {
  fireEvent.click(await screen.findByRole('button', { name: 'More' }))
  fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Edit' }))
}

beforeEach(() => {
  config.mockImplementation(() => Promise.resolve({ jobs: pair() }))
  saveConfig.mockReset()
  saveConfig.mockImplementation((jobs: RawJob[]) => Promise.resolve({ jobs }))
  went.mockClear()
})
afterEach(cleanup)

describe('a job page', () => {
  it('says beside the next run which network the job waits for', async () => {
    page('photos', [], [], { nextRun: '2099-03-04T18:00:00Z', held: 'otherWifi' })
    expect((await screen.findByText(/next run/)).nextElementSibling?.textContent).toBe(en['jobs.held.otherWifi'])
  })

  it('offers no filter for the files while there are none', async () => {
    page()
    await waitFor(() => expect(screen.getAllByText(en['jobs.historyEmpty'])).toHaveLength(2))
    expect(screen.queryByRole('button', { name: 'Filter by What happened' })).toBeNull()
  })

  it('opens with a flat head whose one filled button runs the job', async () => {
    page()
    expect(await screen.findByRole('heading', { level: 1, name: 'photos' })).toBeTruthy()
    await screen.findByRole('button', { name: 'More' })
    const filled = screen.getAllByRole('button').filter((b) => b.className.split(' ').includes('glim-btn--accent'))
    expect(filled.map((b) => b.textContent?.trim())).toEqual(['Run now'])
  })

  it('lines Back, More and Run now up in one box: one height, one corner, one glyph size', async () => {
    page()
    const back = await screen.findByRole('button', { name: 'Back' })
    const more = screen.getByRole('button', { name: 'More' })
    const run = screen.getByRole('button', { name: 'Run now' })
    for (const b of [back, more, run]) {
      expect(b.classList.contains('glim-btn-key'), b.getAttribute('aria-label') ?? '').toBe(true)
      expect(b.className).not.toMatch(/rounded-/)
    }
    expect(back.classList.contains('glim-glyph-only')).toBe(true)
    expect(more.classList.contains('glim-glyph-only')).toBe(true)
    expect(run.closest('.al-key-row')).toBe(back.closest('.al-key-row'))
    expect(run.closest('.al-key-row')).not.toBeNull()
  })

  it('goes back through a bare glyph in a narrow window, as the phone app does', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    page()
    const back = await screen.findByRole('button', { name: 'Back' })
    expect(back.classList.contains('glim-btn-bare')).toBe(true)
    vi.unstubAllGlobals()
  })

  it('says the run is stopping until it has stopped', async () => {
    render(
      <ToastProvider>
        <LiveJobs.Provider
          value={{ jobs: [{ ...job('photos'), running: true }], findings: [], conflicted: [], progress: {}, speeds: {}, moving: {}, onSaved: () => undefined }}
        >
          <JobPage name="photos" />
        </LiveJobs.Provider>
      </ToastProvider>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel the run' }))
    const stopping = await screen.findByRole('button', { name: 'Stopping the run' })
    expect((stopping as HTMLButtonElement).disabled).toBe(true)
  })

  it('names the last step of a run, when files already alike are noted and no bytes move', async () => {
    const event = { job: 'photos', phase: 'progress', kind: 'record', path: 'a.jpg', done: 5, total: 10 } as RunEvent
    render(
      <ToastProvider>
        <LiveJobs.Provider
          value={{ jobs: [{ ...job('photos'), running: true }], findings: [], conflicted: [], progress: { photos: event }, speeds: {}, moving: {}, onSaved: () => undefined }}
        >
          <JobPage name="photos" />
        </LiveJobs.Provider>
      </ToastProvider>,
    )
    expect(await screen.findByText('Noting files already the same on both sides')).toBeTruthy()
  })

  it.each([
    [{ done: 0, total: 10 }, 0, 'Working through the changes'],
    [{ kind: 'mkdir', path: 'a', done: 1, total: 10 }, 0, 'Creating folders'],
    [{ kind: 'mkdir', path: 'a', done: 1, total: 10 }, 2048, 'Copying files'],
    [{ kind: 'trash', path: 'a.jpg', done: 9, total: 10 }, 0, 'Removing files'],
  ])('says what its count counts once both sides are read: %o at %d bytes a second', async (step, speed, line) => {
    const event = { job: 'photos', phase: 'progress', ...step } as RunEvent
    render(
      <ToastProvider>
        <LiveJobs.Provider
          value={{ jobs: [{ ...job('photos'), running: true }], findings: [], conflicted: [], progress: { photos: event }, speeds: { photos: speed }, moving: {}, onSaved: () => undefined }}
        >
          <JobPage name="photos" />
        </LiveJobs.Provider>
      </ToastProvider>,
    )
    expect(await screen.findByText(line)).toBeTruthy()
  })

  it('moves its bar inside a single large file', async () => {
    const event = { job: 'photos', phase: 'progress', done: 0, total: 1, share: 0.43 } as RunEvent
    render(
      <ToastProvider>
        <LiveJobs.Provider
          value={{ jobs: [{ ...job('photos'), running: true }], findings: [], conflicted: [], progress: { photos: event }, speeds: { photos: 2048 }, moving: {}, onSaved: () => undefined }}
        >
          <JobPage name="photos" />
        </LiveJobs.Provider>
      </ToastProvider>,
    )
    expect(await screen.findByText('0 of 1 · 43%')).toBeTruthy()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('43')
  })

  it('leads back to the jobs from its head', async () => {
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    expect(went).toHaveBeenCalledWith({ tab: 'jobs', job: '' })
  })

  it('lays every file line out on the columns of its head, with no job column of its own', async () => {
    log.mockResolvedValueOnce([copied])
    page()
    const row = (await screen.findByText('a/b.jpg')).closest('li') as HTMLElement
    expect([...row.children].map((c) => (c as HTMLElement).style.order)).toEqual(['0', '1', '2', '3'])
    expect(row.textContent).not.toContain('photos')
  })

  it('lays every run out on the columns of its head, with the bytes it sent', async () => {
    const at = '2027-03-01T03:00:00Z'
    history.mockImplementation(() =>
      Promise.resolve([
        {
          ID: 1, Job: 'photos', Started: at, Finished: at, Copied: 3, Moved: 1, Trashed: 2, Conflicts: 0,
          DirsMade: 0, DirsRemoved: 0, Unchanged: 0, Skipped: 0, Err: '', Bytes: 1536,
        },
      ]),
    )
    page()
    const runs = (await screen.findByRole('heading', { level: 2, name: 'Runs' })).closest('.glim-panel') as HTMLElement
    expect(within(runs).getByText('Transferred')).toBeTruthy()
    const cell = await within(runs).findByText('1.5 KB')
    const row = cell.closest('li') as HTMLElement
    expect([...row.children].map((c) => (c as HTMLElement).style.order)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8'])
    history.mockImplementation(() => Promise.resolve([]))
  })

  it('filters the files touched from the head of their list, with no buttons over it', async () => {
    log.mockResolvedValueOnce([copied])
    page()
    expect(await screen.findByRole('button', { name: 'Filter by What happened' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Filter' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull()
  })

  it('starts the check when another page of the app asks for its card, then forgets the ask', async () => {
    openJobCard('photos', 'check')
    page()
    await waitFor(() => expect(checkJob).toHaveBeenCalledWith('photos'))
    expect(window.location.search).toBe('')
    expect(window.history.state).toBeNull()
    window.history.replaceState(null, '', '/')
  })

  it.each([
    ['check', 'Check this job'],
    ['preview', 'Show what would happen'],
  ])('goes to the %s card for a link from elsewhere and waits there for a click', async (card, start) => {
    checkJob.mockClear()
    plan.mockClear()
    window.history.replaceState(null, '', `/jobs/photos?card=${card}`)
    page()
    await waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe(start))
    expect(window.location.search).toBe('')
    expect(checkJob).not.toHaveBeenCalled()
    expect(plan).not.toHaveBeenCalled()
    window.history.replaceState(null, '', '/')
  })

  it('previews the job from More in its own card', async () => {
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Preview' }))
    await waitFor(() => expect(plan).toHaveBeenCalledWith('photos'))
  })

  it('checks the job from More in its own card', async () => {
    checkJob.mockClear()
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Check this job' }))
    await waitFor(() => expect(checkJob).toHaveBeenCalledWith('photos'))
  })

  it('takes Find duplicates from More to its card, ready to search a side', async () => {
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Find duplicates' }))
    await waitFor(() =>
      expect(document.activeElement?.textContent?.trim()).toBe('Find duplicates on the left side'),
    )
  })

  it('has a card for each thing it does, none of them folded', async () => {
    page()
    for (const title of ['Runs', 'Files', 'Preview', 'Check', 'Duplicates']) {
      expect(await screen.findByRole('heading', { level: 2, name: new RegExp(`^${title}`) })).toBeTruthy()
    }
    expect(document.querySelector('[aria-expanded="false"]:not([aria-haspopup])')).toBeNull()
  })

  it('edits the job in a window that keeps its name while it is retyped', async () => {
    page()
    await openEditor()
    const window = await screen.findByRole('dialog', { name: 'Edit photos' })
    const name = within(window).getByDisplayValue('photos') as HTMLInputElement
    fireEvent.change(name, { target: { value: 'photosx' } })
    expect(screen.getByRole('dialog', { name: 'Edit photos' })).toBeTruthy()
    expect(name.value).toBe('photosx')
  })

  it('moves to the new address when the job is saved under a new name', async () => {
    window.history.replaceState(null, '', '/jobs/photos')
    const before = window.history.length
    page()
    await openEditor()
    const editor = await screen.findByRole('dialog', { name: 'Edit photos' })
    fireEvent.change(within(editor).getByDisplayValue('photos'), { target: { value: 'pictures' } })
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(window.location.pathname).toBe('/jobs/pictures'))
    expect(window.history.length).toBe(before)
    window.history.replaceState(null, '', '/')
  })

  it('puts the entry back when the edit is cancelled', async () => {
    page()
    await openEditor()
    const window = await screen.findByRole('dialog', { name: 'Edit photos' })
    fireEvent.change(within(window).getByDisplayValue('nas:photos'), { target: { value: 'nas:elsewhere' } })
    fireEvent.click(within(window).getByRole('button', { name: 'Cancel' }))
    await openEditor()
    expect(within(await screen.findByRole('dialog')).getByDisplayValue('nas:photos')).toBeTruthy()
  })

  it('keeps Run now in view and everything else in More, Pause without a bubble and Remove last and plain', async () => {
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    const menu = await screen.findByRole('menu')
    const entries = within(menu).getAllByRole('menuitem')
    expect(entries.map((m) => m.textContent)).toEqual([
      'Pause', 'Edit', 'Duplicate', 'Run log', 'Preview', 'Check this job', 'Find duplicates', "Open this job's trash", 'Start over', 'Delete',
    ])
    expect(entries.at(-1)!.className).not.toMatch(/statusFail|text-red|border-t/)
    expect(entries.at(-1)!.previousElementSibling?.getAttribute('role')).toBe('menuitem')
    expect(entries[0]!.getAttribute('data-tip')).toBeNull()
    for (const name of ['Pause', 'Edit']) expect(screen.queryByRole('button', { name })).toBeNull()
  })

  it('opens the run going from Run log while the job runs', async () => {
    const at = '2027-03-01T03:00:00Z'
    history.mockImplementation(() =>
      Promise.resolve([
        {
          ID: -1, Job: 'photos', Started: at, Finished: '', Copied: 2, Moved: 0, Trashed: 0, Conflicts: 0,
          DirsMade: 0, DirsRemoved: 0, Unchanged: 0, Skipped: 0, Err: '', Running: true,
        },
      ]),
    )
    render(
      <ToastProvider>
        <LiveJobs.Provider
          value={{ jobs: [{ ...job('photos'), running: true }], findings: [], conflicted: [], progress: {}, speeds: {}, moving: {}, onSaved: () => undefined }}
        >
          <JobPage name="photos" />
        </LiveJobs.Provider>
      </ToastProvider>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Run log' }))
    expect(await screen.findByRole('dialog', { name: /^photos, / })).toBeTruthy()
    history.mockImplementation(() => Promise.resolve([]))
  })

  it('keeps Run log off for a job that never ran', async () => {
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    const entry = within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Run log' })
    expect((entry as HTMLButtonElement).disabled).toBe(true)
  })

  it('pauses the job from More', async () => {
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Pause' }))
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
    expect(saveConfig.mock.calls[0][0][0]).toEqual(expect.objectContaining({ name: 'photos', disabled: true }))
  })

  it('starts a job over from More after a second press, and says so', async () => {
    forgetJobState.mockClear()
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Start over' }))
    const ask = await screen.findByRole('dialog')
    expect(ask.textContent).toContain('photos forgets what its runs did so far.')
    fireEvent.click(within(ask).getByRole('button', { name: 'Start over' }))
    expect(forgetJobState).not.toHaveBeenCalled()
    fireEvent.click(within(ask).getByRole('button', { name: /Really start over\?/ }))
    expect(await screen.findByText('photos starts over with its next run.')).toBeTruthy()
    expect(forgetJobState).toHaveBeenCalledWith('photos')
  })

  it('offers no start over while the job runs', async () => {
    page('photos', [], [], { running: true })
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    expect((await screen.findByRole('menuitem', { name: 'Start over' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('keeps a job whose record a run still holds, and says why', async () => {
    forgetJobState.mockImplementationOnce(() =>
      Promise.reject(Object.assign(new Error('busy'), { code: 'job-running', values: { job: 'photos' } })),
    )
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete it' }))
    fireEvent.click(screen.getByRole('button', { name: /^Really / }))
    expect(await screen.findByText('photos is running right now. Try again once the run has finished.')).toBeTruthy()
    expect(saveConfig).not.toHaveBeenCalled()
  })

  it('removes only this job from More and goes back to the list', async () => {
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete it' }))
    fireEvent.click(screen.getByRole('button', { name: /^Really / }))
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
    expect(saveConfig.mock.calls[0][0]).toEqual([pair()[1]])
    await waitFor(() => expect(went).toHaveBeenCalledWith({ tab: 'jobs', job: '' }))
  })

  it('names a waiting conflict in its head and leads to it', async () => {
    page('photos', ['photos'])
    fireEvent.click(await screen.findByRole('button', { name: 'Conflict waiting' }))
    expect(went).toHaveBeenCalledWith({ tab: 'conflicts', job: 'photos' })
  })

  it('says why the last run failed at the top of the runs', async () => {
    const at = '2027-03-01T03:00:00Z'
    const refused: Run = {
      ID: 1, Job: 'photos', Started: at, Finished: at, Copied: 0, Moved: 0, Trashed: 0, Conflicts: 0,
      DirsMade: 0, DirsRemoved: 0, Unchanged: 0, Skipped: 0, Err: 'x509: certificate signed by unknown authority',
      Failure: { code: 'certificateUntrusted' },
    }
    const shown = (recent: Run[]) =>
      render(
        <ToastProvider>
          <LiveJobs.Provider
            value={{ jobs: [{ ...job('photos'), recent }], findings: [], conflicted: [], progress: {}, speeds: {}, moving: {}, onSaved: () => undefined }}
          >
            <JobPage name="photos" />
          </LiveJobs.Provider>
        </ToastProvider>,
      )

    shown([refused])
    const runs = (await screen.findByRole('heading', { level: 2, name: 'Runs' })).closest('.glim-panel') as HTMLElement
    const why = within(runs).getByText(en['failure.certificateUntrusted'])
    expect(why.closest('.bg-statusFailBg')).toBe(runs.children[1])
    cleanup()

    shown([{ ...refused, Err: '', Failure: undefined }, refused])
    await screen.findByRole('heading', { level: 2, name: 'Runs' })
    expect(screen.queryByText(en['failure.certificateUntrusted'])).toBeNull()
  })

  it('says so when no job has the name', async () => {
    page('films')
    expect(await screen.findByText('There is no job by this name.')).toBeTruthy()
  })

  it('edits a job in one window with every setting on one of its tabs', async () => {
    page()
    await openEditor()
    const editor = await screen.findByRole('dialog')
    expect(within(editor).queryByRole('switch', { name: 'Use global settings' })).toBeNull()
    expect(within(editor).queryByText('global')).toBeNull()
    expect(within(openPart('Deleted files')).getByRole('switch', { name: 'Keep a trash on each side' })).toBeTruthy()
    const kinds = within(openPart('When')).getByRole('tablist', { name: en['edit.when'] })
    expect(kinds.closest('[inert]')).toBeNull()
    fireEvent.click(within(kinds).getByRole('tab', { name: 'Every day' }))
    expect(within(kinds).getByRole('tab', { name: 'Every day' }).getAttribute('aria-selected')).toBe('true')
  })

  it('shows and saves the values the job carries, with nothing filled in from elsewhere', async () => {
    config.mockImplementation(() =>
      Promise.resolve({ jobs: [{ ...pair()[0]!, schedule: '0 3 * * *', metadata: true, transfers: 8 }, pair()[1]!] }),
    )
    page()
    await openEditor()
    const editor = await screen.findByRole('dialog')
    expect(within(within(openPart('When')).getByRole('tablist', { name: en['edit.when'] })).getByRole('tab', { name: 'Every day' }).getAttribute('aria-selected')).toBe('true')
    expect(within(openPart('Which files')).getByRole('switch', { name: en['edit.metadata'] }).getAttribute('aria-checked')).toBe('true')
    expect((within(openPart('Transfer')).getByRole('spinbutton', { name: en['engine.transfers'] }) as HTMLInputElement).value).toBe('8')
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
    expect(saveConfig.mock.calls[0][0].find((j) => j.name === 'photos')).toMatchObject({ schedule: '0 3 * * *', metadata: true, transfers: 8 })
  })

  it.each([true, false])('keeps the letter case and the state file of a job, which the window does not show, with foldCase %s', async (foldCase) => {
    config.mockImplementation(() => Promise.resolve({ jobs: [{ ...pair()[0]!, foldCase, state: 'elsewhere/old.db' }, pair()[1]!] }))
    page()
    await openEditor()
    const editor = await screen.findByRole('dialog')
    fireEvent.change(within(editor).getByRole('textbox', { name: en['edit.name'] }), { target: { value: 'pictures' } })
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
    expect(saveConfig.mock.calls[0][0].find((j) => j.name === 'pictures')).toMatchObject({ foldCase, state: 'elsewhere/old.db' })
  })

  it('leaves out of an edited job what limits no network', async () => {
    config.mockImplementation(() =>
      Promise.resolve({ jobs: [{ ...pair()[0]!, noMobile: false, wifis: [], reconnectFor: '3m0s' }, { ...pair()[1]!, noRoaming: false }] }),
    )
    page()
    await openEditor()
    const editor = await screen.findByRole('dialog')
    fireEvent.click(within(openPart('Which files')).getByRole('switch', { name: en['edit.metadata'] }))
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
    const [photos, music] = JSON.parse(JSON.stringify(saveConfig.mock.calls[0][0])) as RawJob[]
    expect(Object.keys(photos)).toEqual(expect.not.arrayContaining(['noMobile', 'wifis', 'reconnectFor']))
    expect(music.noRoaming).toBe(false)
  })
  it('stacks the two sides around the turned switch alone once the window is narrow', async () => {
    const real = globalThis.ResizeObserver
    let width = 900
    globalThis.ResizeObserver = class {
      constructor(private report: ResizeObserverCallback) {}
      observe() {
        this.report([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver)
      }
      disconnect() {}
      unobserve() {}
    } as unknown as typeof ResizeObserver
    try {
      page()
      await openEditor()
      let way = (await screen.findByRole('dialog')).querySelector('[data-new="job-window"]') as HTMLElement
      expect(way.hasAttribute('data-stacked')).toBe(false)
      expect(way.querySelector('[data-turned]')).toBeNull()
      expect(way.querySelectorAll('.al-way-track')).toHaveLength(2)
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

      width = 500
      await openEditor()
      way = (await screen.findByRole('dialog')).querySelector('[data-new="job-window"]') as HTMLElement
      expect(way.hasAttribute('data-stacked')).toBe(true)
      expect(way.querySelector('[data-turned]')).not.toBeNull()
      expect(way.querySelector('.al-way-track')).toBeNull()
    } finally {
      globalThis.ResizeObserver = real
    }
  })

  it('answers a held run on the page while the anomaly notes are off', async () => {
    const held: Finding = { id: 'f1', job: 'photos', kind: 'delete', severity: 'critical', held: true, since: '2027-03-01T03:00:00Z', seen: '', open: true }
    followSettings({ anomalies: { off: true } })
    page('photos', [], [held])
    const card = (await screen.findByText('This run would delete 0 of 0 files (0 %, limit 0 %).')).closest('li') as HTMLElement
    expect(within(card).getByRole('button', { name: 'Take back' })).toBeTruthy()
    expect(within(card).queryByRole('button', { name: 'Open job' })).toBeNull()
    const filled = screen.getAllByRole('button').filter((b) => b.className.split(' ').includes('glim-btn--accent'))
    expect(filled.map((b) => b.textContent?.trim())).toEqual(['Run now'])
    followSettings({})
  })

  it('leads from waiting deletions to the preview on the page while the anomaly notes are off', async () => {
    const waiting: Finding = { id: 'f2', job: 'photos', kind: 'waiting', severity: 'info', held: false, count: 2, since: '2027-03-01T03:00:00Z', seen: '', open: true }
    followSettings({ anomalies: { off: true } })
    page('photos', [], [waiting])
    const card = (await screen.findByText(/Deletions are waiting for you \(2\)/)).closest('li') as HTMLElement
    expect(within(card).queryByRole('button', { name: 'Run now' })).toBeNull()
    fireEvent.click(within(card).getByRole('button', { name: 'Preview' }))
    await waitFor(() => expect(document.getElementById('job-preview')!.textContent).toContain('Working out'))
    followSettings({})
  })

  it('shows damaged files beside a held run while the anomaly notes are off, and lets both be answered', async () => {
    const held: Finding = { id: 'f1', job: 'photos', kind: 'delete', severity: 'critical', held: true, since: '2027-03-01T03:00:00Z', seen: '', open: true }
    const damaged: Finding = { id: 'f3', job: 'photos', kind: 'damaged', severity: 'critical', held: false, count: 1, paths: ['a.jpg'], since: '2027-03-01T03:00:00Z', seen: '', open: true }
    followSettings({ anomalies: { off: true } })
    page('photos', [], [held, damaged])
    expect(await screen.findByRole('button', { name: 'Take back' })).toBeTruthy()
    const card = document.getElementById('finding-f3') as HTMLElement
    expect(within(card).getByText('a.jpg')).toBeTruthy()
    fireEvent.click(within(card).getByRole('button', { name: 'Acknowledge' }))
    expect(acknowledgeAnomaly).toHaveBeenCalledWith('f3')
    await waitFor(() => expect(saved).toHaveBeenCalled())
    followSettings({})
  })

  it('counts no notes that lead to the Anomalies page while it is hidden', async () => {
    const damaged: Finding = { id: 'f3', job: 'photos', kind: 'damaged', severity: 'critical', held: false, count: 1, paths: ['a.jpg'], since: '2027-03-01T03:00:00Z', seen: '', open: true }
    followSettings({ anomalies: { off: true } })
    page('photos', [], [damaged])
    await screen.findByText('a.jpg')
    expect(screen.queryByText('Notes: 1')).toBeNull()
    followSettings({})
  })

  it('says what a run usually does once the job is learned', async () => {
    learning.mockImplementation(() =>
      Promise.resolve([
        {
          job: 'photos',
          runs: 12,
          usual: [
            { figure: 'deleted', low: 0, high: 6 },
            { figure: 'duration', low: 45, high: 150 },
          ],
        },
      ] as JobLearning[]),
    )
    page()
    expect(await screen.findByText('Files deleted per run: 0 to 6')).toBeTruthy()
    expect(screen.getByText('Time per run: 45 s to 3 min')).toBeTruthy()
    learning.mockImplementation(() => Promise.resolve([]))
  })

  it('shows no usual ranges while the job is still learning', async () => {
    learning.mockImplementation(() => Promise.resolve([{ job: 'photos', runs: 3 }]))
    page()
    await screen.findByRole('heading', { level: 1, name: 'photos' })
    await waitFor(() => expect(learning).toHaveBeenCalled())
    expect(screen.queryByText('Usual run')).toBeNull()
    learning.mockImplementation(() => Promise.resolve([]))
  })
})

describe('Run now on a job page', () => {
  it('asks for the jobs again once the engine has taken the run', async () => {
    saved.mockClear()
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'Run now' }))
    await waitFor(() => expect(saved).toHaveBeenCalled())
  })
})

describe('the minimum age in the job editor', () => {
  async function editor(own: Partial<RawJob>) {
    config.mockImplementation(() => Promise.resolve({ jobs: [{ ...pair()[0]!, ...own }, pair()[1]!] }))
    page()
    await openEditor()
    return screen.findByRole('dialog')
  }

  async function written() {
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveConfig).toHaveBeenCalled())
    return saveConfig.mock.calls[0][0].find((j) => j.name === 'photos')
  }

  it('writes the days picked for a one-way job', async () => {
    await editor({ direction: 'leftToRight', mode: 'move' })
    const ages = within(openPart('Deleted files')).getByRole('tablist', { name: en['edit.minAge'] })
    fireEvent.click(within(ages).getByRole('tab', { name: en['edit.minAge.days'].replace('{days}', '30') }))
    expect((await written())?.minAgeDays).toBe(30)
  })

  it('takes any number of days as a custom age', async () => {
    const dialog = await editor({ direction: 'leftToRight', minAgeDays: 45 })
    const ages = within(openPart('Deleted files')).getByRole('tablist', { name: en['edit.minAge'] })
    expect(within(ages).getByRole('tab', { name: en['edit.minAge.custom'] }).getAttribute('aria-selected')).toBe('true')
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: en['edit.minAge'], description: en['edit.minAgeUnit'] }), { target: { value: '90' } })
    expect((await written())?.minAgeDays).toBe(90)
  })

  it('is not offered to a job that runs both ways', async () => {
    const dialog = await editor({ direction: 'both' })
    expect(within(dialog).queryByRole('tablist', { name: en['edit.minAge'] })).toBeNull()
  })

  it('goes when the job is turned to run both ways', async () => {
    const dialog = await editor({ direction: 'rightToLeft', minAgeDays: 30 })
    fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(`^${en['direction.label']}:`) }))
    expect(within(dialog).queryByRole('tablist', { name: en['edit.minAge'] })).toBeNull()
    expect((await written())?.minAgeDays).toBeUndefined()
  })
})

describe("the link between a job's two sides", () => {
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(900)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function editor(direction: Direction) {
    config.mockImplementation(() => Promise.resolve({ jobs: [{ ...pair()[0]!, direction }, pair()[1]!] }))
    page()
    await openEditor()
    return screen.findByRole('dialog')
  }

  const heads = (dialog: HTMLElement) =>
    (['left', 'right'] as const).map((side) => dialog.querySelector(`.al-way-track[data-side="${side}"]`)?.hasAttribute('data-head'))

  it('ends the link in a head where files arrive, following the switch', async () => {
    const dialog = await editor('leftToRight')
    const turn = () => fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(`^${en['direction.label']}:`) }))
    expect(heads(dialog)).toEqual([false, true])
    turn()
    expect(heads(dialog)).toEqual([true, false])
    turn()
    expect(heads(dialog)).toEqual([true, true])
  })

  it('stands under the name in the one card the window has', async () => {
    const dialog = await editor('both')
    const way = dialog.querySelector('[data-new="job-window"]')!
    const name = within(dialog).getByRole('textbox', { name: en['edit.name'] })
    expect(dialog.classList.contains('glim-modal-card')).toBe(true)
    expect(name.compareDocumentPosition(way) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('keeps the name in a field of its own name', async () => {
    const dialog = await editor('both')
    expect((within(dialog).getByRole('textbox', { name: en['edit.name'] }) as HTMLInputElement).value).toBe('photos')
  })

  it('leaves Save the only filled accent button', async () => {
    const dialog = await editor('both')
    expect([...dialog.querySelectorAll('.glim-btn--accent')].map((b) => b.textContent)).toEqual([en['edit.save']])
  })
})

describe('the monthly check on the job page', () => {
  const began = '2027-03-01T03:00:00Z'
  const last = { began, finished: '2027-03-01T04:00:00Z', compared: 1200, unread: 34, found: 0 }
  const panel = () => document.getElementById('job-check') as HTMLElement

  it('says nothing before the first one has begun', async () => {
    page()
    await screen.findByRole('button', { name: 'Check this job' })
    expect(panel().querySelector('p')).toBeNull()
  })

  it('says when it was last made and how many files it saw', async () => {
    page('photos', [], [], { check: { last } })
    expect(await screen.findByText(/^Last monthly check: /)).toBeTruthy()
    expect(screen.getByText('Files checked: 1,234')).toBeTruthy()
    expect(screen.getByText('Compared by size and time only: 34')).toBeTruthy()
  })

  it('leaves out the files compared by size and time when there were none', async () => {
    page('photos', [], [], { check: { last: { ...last, unread: 0 } } })
    expect(await screen.findByText('Files checked: 1,200')).toBeTruthy()
    expect(screen.queryByText(/size and time only/)).toBeNull()
  })

  it('counts the damaged files it found', async () => {
    page('photos', [], [], { check: { last: { ...last, found: 2 } } })
    expect(await screen.findByText('Damaged files: 2')).toBeTruthy()
  })

  it('says how far a paused one is', async () => {
    page('photos', [], [], { check: { last, going: { began, running: false, done: 300, total: 4000 } } })
    expect(await screen.findByText('The monthly check has paused at 300 of 4,000 files and goes on by itself')).toBeTruthy()
    expect(screen.queryByText(/^Last monthly check/)).toBeNull()
  })

  it('keeps to the last one until the files of the next are counted', async () => {
    page('photos', [], [], { check: { last, going: { began, running: true, done: 0, total: 0 } } })
    expect(await screen.findByText(/^Last monthly check: /)).toBeTruthy()
    expect(screen.queryByText(/of 0 files/)).toBeNull()
  })

  it('counts on while it runs', async () => {
    fileCheck.mockResolvedValue({ going: { began, running: true, done: 900, total: 4000 }, findings: [] })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      page('photos', [], [], { check: { going: { began, running: true, done: 300, total: 4000 } } })
      expect(await screen.findByText('The monthly check is running: 300 of 4,000 files')).toBeTruthy()
      await act(() => vi.advanceTimersByTimeAsync(6000))
      expect(screen.getByText('The monthly check is running: 900 of 4,000 files')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })
})
