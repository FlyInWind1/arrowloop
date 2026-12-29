// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { HistoryStats, Run } from '../lib/api'

// Noon, so that a run of a few minutes ago is still one of today.
const now = new Date()
now.setHours(12, 0, 0, 0)
vi.useFakeTimers({ now, toFake: ['Date'] })
const minutesAgo = (n: number) => new Date(now.getTime() - n * 60_000).toISOString()

let id = 0
function run(over: Partial<Run> = {}): Run {
  const started = over.Started ?? minutesAgo(1)
  return {
    ID: ++id, Job: 'photos', Started: started, Finished: started, Copied: 0, Moved: 0, Trashed: 0, Conflicts: 0,
    DirsMade: 0, DirsRemoved: 0, Unchanged: 0, Skipped: 0, Err: '', Bytes: 0, ...over,
  }
}

let listed: Run[] = []
let stats: HistoryStats | null = null

vi.mock('../lib/api', async (actual) => ({
  ...(await actual<typeof import('../lib/api')>()),
  api: {
    history: () => Promise.resolve(listed),
    historyStats: () => (stats ? Promise.resolve(stats) : Promise.reject(new Error('none'))),
    log: () => Promise.resolve([]),
  },
}))

globalThis.IntersectionObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof IntersectionObserver

const { History } = await import('./History')
const { en } = await import('../lib/i18n')

const page = () => render(<History runs={listed} jobs={[]} closed={null} onFindingChanged={() => {}} />)
const runButton = (job: string) => screen.findByRole('button', { name: new RegExp(`^${job}`) })

beforeEach(() => {
  listed = []
  stats = null
})
afterEach(cleanup)

describe('the runs in History', () => {
  it('say in one line what a run did, naming only the figures that are not zero', async () => {
    listed = [run({ Copied: 3, Moved: 1, Trashed: 2, Conflicts: 5, Skipped: 4, Bytes: 2.2 * 1024 ** 3 })]
    page()
    expect((await runButton('photos')).textContent).toContain(
      '3 copied· 1 moved· 2 to the trash· 5 conflicts· 4 left for later· 2.2\u00a0GB transferred',
    )
  })

  it.each([
    ['green once somebody settled every conflict', { Conflicts: 2, Undecided: 0 }, 'ok'],
    ['orange while a conflict holds both versions', { Conflicts: 2, Undecided: 1 }, 'warn'],
    ['green with files left for later', { Skipped: 4 }, 'ok'],
  ])('are %s', async (_, over, state) => {
    listed = [run(over)]
    page()
    expect((await runButton('photos')).querySelector('[data-state]')?.getAttribute('data-state')).toBe(state)
  })

  it('say a run that touched nothing changed nothing', async () => {
    listed = [run()]
    page()
    expect((await runButton('photos')).textContent).toContain('nothing changed')
  })

  it('stand under the day they ran on, with how many there were', async () => {
    listed = [run({ Job: 'photos' }), run({ Job: 'music', Started: minutesAgo(2) })]
    page()
    const today = (await runButton('photos')).closest('section') as HTMLElement
    expect(within(today).getByRole('heading').textContent).toMatch(/^Today.*2 runs$/)
    expect(within(today).getByRole('button', { name: /^music/ })).toBeTruthy()
  })

  it('start at today with a note when nothing has run yet today', async () => {
    const yesterday = new Date(now)
    yesterday.setDate(now.getDate() - 1)
    yesterday.setHours(12, 0, 0, 0)
    listed = [run({ Started: yesterday.toISOString() })]
    page()
    await runButton('photos')
    expect(screen.getByText('Nothing has run today yet.')).toBeTruthy()
    const [first, second] = [...document.querySelectorAll('[data-glim="RunDays"] h3')].map((h) => h.textContent)
    expect(first).toMatch(/^Today/)
    expect(second).toMatch(/^Yesterday/)
  })

  it('offer nothing to filter or search until something has run', async () => {
    page()
    expect(await screen.findByText(en['history.empty'])).toBeTruthy()
    expect(document.querySelector('[data-head]')).toBeNull()
    cleanup()
    listed = [run()]
    page()
    await runButton('photos')
    expect(document.querySelector('[data-head]')).toBeTruthy()
  })

  it('fold the quiet runs of a busy day into one row that opens on a click', async () => {
    listed = [run({ Job: 'changed', Copied: 1 }), ...Array.from({ length: 6 }, (_, i) => run({ Job: `quiet${i}`, Started: minutesAgo(i + 2) }))]
    page()
    await runButton('changed')
    const fold = screen.getByRole('button', { name: /6 more runs without changes/ })
    expect(fold.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('button', { name: /^quiet0/ })).toBeNull()
    fireEvent.click(fold)
    expect(fold.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('button', { name: /^quiet0/ })).toBeTruthy()
  })

  it('lead with the month at a glance: how many ran, and how many of them failed', async () => {
    listed = [run()]
    stats = {
      from: '', to: '', days: 30, zone: 'UTC', job: '', byJob: false,
      // The engine fills in every day of the window, the quiet ones too.
      rows: Array.from({ length: 30 }, (_, i) => ({ day: `2027-03-${String(i + 1).padStart(2, '0')}`, runs: i ? 0 : 4, failed: i ? 0 : 1 })),
      totals: { runs: 4, failed: 1 },
    } as unknown as HistoryStats
    page()
    expect(await screen.findByText('4 runs in the last 30 days')).toBeTruthy()
    expect(screen.getByText(/^1 of them failed · last today at /)).toBeTruthy()
  })
})
