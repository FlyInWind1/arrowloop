// @vitest-environment jsdom
// The Trash, Anomalies and History pages, each held to the list rules it was
// built for.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Finding, FindingListing } from '../lib/anomalies'
import type { Job, Run, TrashSide } from '../lib/api'
import type { JobLearning } from '../lib/anomalies'
import type { FileCheckReport } from '../lib/fileCheck'
import { Places } from '../lib/places'
import { ToastProvider } from '../lib/toast'

const pruneTrash = vi.fn((_job: string, _side: string, days: number, _mark: string) => Promise.resolve({ entries: days }))
const history = vi.fn(() => Promise.resolve([] as Run[]))

const answerAnomaly = vi.fn((_id: string, _answer: string, _mark?: string): Promise<unknown> => Promise.resolve({}))
const learning = vi.fn(() => Promise.resolve([] as JobLearning[]))
const fileCheck = vi.fn((_job: string): Promise<FileCheckReport> => Promise.resolve({ findings: [] }))

vi.mock('../lib/api', () => ({
  api: {
    pruneTrash: (job: string, side: string, days: number, mark: string) => pruneTrash(job, side, days, mark),
    config: () => Promise.resolve({ jobs: [] }),
    settings: () => Promise.resolve({}),
    learning: () => learning(),
    fileCheck: (job: string) => fileCheck(job),
    answerAnomaly: (id: string, answer: string, mark?: string) => answerAnomaly(id, answer, mark),
    history: () => history(),
    log: () => Promise.resolve([]),
    historyStats: () => Promise.reject(new Error('none')),
    runEntries: () => Promise.resolve([]),
  },
}))

const { Trash } = await import('./Trash')
const { Anomalies } = await import('./Anomalies')
const { History } = await import('./History')

globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver
globalThis.IntersectionObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof IntersectionObserver

const scrolled = vi.fn()
Element.prototype.scrollIntoView = function (this: Element) {
  scrolled(this.id)
}

afterEach(cleanup)

function wrap(node: ReactNode) {
  render(<ToastProvider>{node}</ToastProvider>)
}

/** The card a node stands on, and whether that card carries a heading badge. */
function cardOf(node: Element) {
  const card = node.closest('[data-glim="Card"]')
  return { card, headed: !!card?.querySelector(':scope > .glim-panel-heading') }
}

/** Whether any card around a node carries a heading badge. */
function underHeading(node: Element): boolean {
  const { card, headed } = cardOf(node)
  if (!card) return false
  return headed || (!!card.parentElement && underHeading(card.parentElement))
}

describe('the trash', () => {
  const side: TrashSide = {
    job: 'docs', side: 'left', store: '', dir: '', total: 1, bytes: 10, mark: 'm',
    entries: [{ path: 'a.txt', runId: 'r1', remote: 'a.txt', size: 10, filed: '2027-03-01T03:00:00Z', modified: '' }],
  } as TrashSide

  it('asks the age in the window of the action that needs it', async () => {
    wrap(<Trash sides={[side]} job="" onJob={() => undefined} onChanged={() => undefined} onCheck={() => undefined} />)
    expect(screen.queryByRole('spinbutton')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Delete old entries' }))
    const window = await screen.findByRole('dialog')
    fireEvent.change(within(window).getByRole('spinbutton'), { target: { value: '7' } })
    fireEvent.click(within(window).getByRole('button', { name: 'Delete old entries' }))
    fireEvent.click(screen.getByRole('button', { name: /^Really / }))
    await waitFor(() => expect(pruneTrash).toHaveBeenCalledWith('docs', 'left', 7, 'm'))
  })

  const music = {
    ...side,
    job: 'music',
    entries: [{ ...side.entries[0], path: 'song.mp3', remote: 'song.mp3' }],
  } as TrashSide

  it('follows the job the address names', () => {
    const { rerender } = render(
      <ToastProvider>
        <Trash sides={[side, music]} job="docs" onJob={() => undefined} onChanged={() => undefined} onCheck={() => undefined} />
      </ToastProvider>,
    )
    expect(screen.queryByText('song.mp3')).toBeNull()
    rerender(
      <ToastProvider>
        <Trash sides={[side, music]} job="" onJob={() => undefined} onChanged={() => undefined} onCheck={() => undefined} />
      </ToastProvider>,
    )
    expect(screen.getByText('song.mp3')).toBeTruthy()
  })

  it('makes emptying the trash the filled button in the corner', () => {
    wrap(<Trash sides={[side, music]} job="" onJob={() => undefined} onChanged={() => undefined} onCheck={() => undefined} />)
    const empty = screen.getByRole('button', { name: 'Empty the trash' })
    expect(empty.closest('[data-testid="page-actions"]')).toBeTruthy()
    expect(empty.className.split(' ')).toContain('glim-btn--accent')
  })

  it('puts its two actions side by side rather than one in a menu', () => {
    wrap(<Trash sides={[side, music]} job="" onJob={() => undefined} onChanged={() => undefined} onCheck={() => undefined} />)
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull()
    const prune = screen.getByRole('button', { name: 'Delete old entries' })
    expect(prune.closest('[data-testid="page-actions"]')).toBeTruthy()
    expect(prune.className.split(' ')).not.toContain('glim-btn--accent')
  })

  it('has no Search button, and names the job a link narrowed it to in a chip that undoes it', () => {
    const onJob = vi.fn()
    wrap(<Trash sides={[side, music]} job="docs" onJob={onJob} onChanged={() => undefined} onCheck={() => undefined} />)
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull()
    expect(screen.getByText('Only docs')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show every job' }))
    expect(onJob).toHaveBeenCalledWith('')
  })
})

describe('the trash list', () => {
  const side: TrashSide = {
    job: 'docs', side: 'left', store: '', dir: '', total: 2, bytes: 109, mark: 'm',
    entries: [
      { path: 'a.txt', runId: 'r1', remote: 'a.txt', size: 10, filed: '2027-03-01T03:00:00Z', modified: '' },
      { path: 'b.txt', runId: 'r1', remote: 'b.txt', size: 99, filed: '2027-03-02T03:00:00Z', modified: '' },
    ],
  } as TrashSide
  const paths = () => screen.getAllByText(/^[ab]\.txt$/).map((e) => e.textContent)

  it('sorts its entries from the heads', () => {
    wrap(<Trash sides={[side]} job="" onJob={() => undefined} onChanged={() => undefined} onCheck={() => undefined} />)
    expect(paths()).toEqual(['a.txt', 'b.txt'])
    fireEvent.click(screen.getByRole('button', { name: 'Size' }))
    fireEvent.click(screen.getByRole('button', { name: 'Size' }))
    expect(paths()).toEqual(['b.txt', 'a.txt'])
    localStorage.clear()
  })

  it('has three tiles that pick a side, and filters the job from the head', () => {
    const music = { ...side, job: 'music', side: 'right', entries: [{ ...side.entries[0], path: 'song.mp3', remote: 'song.mp3' }], total: 1 } as TrashSide
    wrap(<Trash sides={[side, music]} job="" onJob={() => undefined} onChanged={() => undefined} onCheck={() => undefined} />)
    const tiles = within(screen.getByRole('group', { name: 'Trash' })).getAllByRole('button')
    expect(tiles.map((b) => b.textContent?.replace(/\d.*$/, '').trim())).toEqual(['All entries', 'Left side', 'Right side'])
    fireEvent.click(screen.getByRole('button', { name: /^Right side/ }))
    expect(screen.queryByText('a.txt')).toBeNull()
    expect(screen.getByText('song.mp3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^All entries/ }))
    expect(screen.getAllByRole('button', { name: 'Filter by Job' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Filter by Job' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('radio', { name: 'docs' }))
    expect(screen.queryByText('song.mp3')).toBeNull()
    expect(screen.getByText('Only docs')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Filter by Job' })).toHaveLength(1)
  })

  it('keeps its answers on the rows and in the corner, with no menu on a right-click', () => {
    wrap(<Trash sides={[side]} job="" onJob={() => undefined} onChanged={() => undefined} onCheck={() => undefined} />)
    fireEvent.contextMenu(screen.getByText('b.txt'))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Put this file back' })).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Empty the trash' }).closest('[data-testid="page-actions"]')).toBeTruthy()
  })
})

describe('the anomalies', () => {
  const finding = (id: string, severity: Finding['severity']): Finding => ({
    id, job: 'docs', kind: severity === 'critical' ? 'delete' : 'overdue', severity, held: severity === 'critical', since: '2027-03-01T03:00:00Z', seen: '', open: true,
  })
  const listing: FindingListing = { open: [finding('c', 'critical'), finding('w', 'warning')], closed: [] }

  function page(focus?: string) {
    wrap(<Anomalies listing={listing} job="" finding={focus} refused={{}} onJob={() => undefined} onChanged={() => undefined} />)
  }

  it('has tiles that pick a severity, keeping the rest of the page', () => {
    page()
    expect(document.querySelectorAll('[id^="finding-"]')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: /^Warnings/ }))
    expect(screen.getByRole('button', { name: /^Warnings/ }).getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelectorAll('[id^="finding-"]')).toHaveLength(1)
    expect(screen.getByRole('button', { name: /^Critical/ })).toBeTruthy()
  })

  it('shows each finding as a card with its answers, and opens no window', () => {
    page('c')
    const card = document.getElementById('finding-c') as HTMLElement
    expect(within(card).getByText('This run would delete 0 of 0 files (0 %, limit 0 %).')).toBeTruthy()
    expect(within(card).getByRole('button', { name: 'Take back' })).toBeTruthy()
    expect(within(card).getByRole('button', { name: 'Run anyway' })).toBeTruthy()
    expect(within(card).getByRole('button', { name: 'Open job' })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(scrolled).toHaveBeenCalledWith('finding-c')
  })

  it('lets run what the question showed, although more has changed behind it', async () => {
    const at = (open: Finding) => (
      <ToastProvider>
        <Anomalies listing={{ open: [open], closed: [] }} job="" refused={{}} onJob={() => undefined} onChanged={() => undefined} />
      </ToastProvider>
    )
    const held: Finding = { ...finding('c', 'critical'), count: 30, known: 40, limit: 50, mark: 'thirty' }
    const { rerender } = render(at(held))
    fireEvent.click(screen.getByRole('button', { name: 'Run anyway' }))
    rerender(at({ ...held, count: 35, mark: 'thirty-five' }))
    const ask = screen.getByRole('dialog')
    expect(ask.textContent).toContain('30 of 40')

    answerAnomaly.mockRejectedValueOnce(Object.assign(new Error('held again'), { code: 'held-again', values: { job: 'docs' } }))
    fireEvent.click(within(ask).getByRole('button', { name: 'Run anyway' }))
    expect(answerAnomaly).toHaveBeenCalledWith('c', 'run', 'thirty')
    expect(await screen.findByText(/"docs" is on hold once more/)).toBeTruthy()
  })

  it('keeps the files a brake counted folded until Show more, then names ten and counts the rest', () => {
    const paths = Array.from({ length: 12 }, (_, i) => `photos/${i}.jpg`)
    const held = { ...finding('c', 'critical'), count: 40, known: 50, paths }
    wrap(<Anomalies listing={{ open: [held], closed: [] }} job="" refused={{}} onJob={() => undefined} onChanged={() => undefined} />)
    expect(screen.queryByText('photos/0.jpg')).toBeNull()
    const more = screen.getByRole('button', { name: 'Show more' })
    expect(more.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(more)
    expect(screen.getByRole('button', { name: 'Show less' }).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('photos/9.jpg')).toBeTruthy()
    expect(screen.queryByText('photos/10.jpg')).toBeNull()
    expect(screen.getByText('and 30 more')).toBeTruthy()
  })

  it('offers Show more only on a card with more to say', () => {
    wrap(<Anomalies listing={{ open: [finding('w', 'warning')], closed: [] }} job="" refused={{}} onJob={() => undefined} onChanged={() => undefined} />)
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('shows only what is open, and leads to the closed ones in History', () => {
    const closed = { ...finding('x', 'warning'), open: false, closed: '2027-03-02T03:00:00Z', outcome: 'acknowledged' } as Finding
    wrap(<Anomalies listing={{ open: [finding('c', 'critical')], closed: [closed] }} job="" refused={{}} onJob={() => undefined} onChanged={() => undefined} />)
    expect(screen.queryByRole('tab', { name: 'Closed' })).toBeNull()
    expect(document.getElementById('finding-x')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Closed ones in History' }))
    expect(localStorage.getItem('arrowloop.history.lastView')).toBe('"findings"')
    expect(window.location.pathname).toBe('/history')
    localStorage.clear()
  })

  it('lists no jobs that have nothing open', () => {
    page()
    expect(screen.queryByText('Nothing open')).toBeNull()
  })

  it('gives every finding a card of its own, with no heading badge', () => {
    page()
    for (const id of ['c', 'w']) {
      const { card, headed } = cardOf(document.getElementById(`finding-${id}`)!.querySelector('p')!)
      expect(card).toBeTruthy()
      expect(headed).toBe(false)
      expect(card!.closest('[id^="finding-"]')?.id).toBe(`finding-${id}`)
    }
  })

  it('keeps the sort row over the cards and outside them', () => {
    page()
    const head = screen.getByRole('columnheader', { name: 'Severity' })
    expect(cardOf(head).card).toBeNull()
    fireEvent.click(within(head).getByRole('button'))
    expect([...document.querySelectorAll('[id^="finding-"]')].map((el) => el.id)).toEqual(['finding-w', 'finding-c'])
  })

  it('searches the cards from the keyboard', () => {
    const photos = { ...finding('w', 'warning'), job: 'photos' }
    wrap(<Anomalies listing={{ open: [finding('c', 'critical'), photos], closed: [] }} job="" refused={{}} onJob={() => undefined} onChanged={() => undefined} />)
    fireEvent.keyDown(screen.getByRole('columnheader', { name: 'Severity' }), { key: 'p' })
    expect(screen.getByRole('searchbox')).toBeTruthy()
    expect(document.getElementById('finding-c')).toBeNull()
    expect(document.getElementById('finding-w')).toBeTruthy()
  })

  it('says so on a card without a heading badge when nothing is open', () => {
    wrap(<Anomalies listing={{ open: [], closed: [] }} job="" refused={{}} onJob={() => undefined} onChanged={() => undefined} />)
    const { card, headed } = cardOf(screen.getByText('No open anomalies.'))
    expect(card).toBeTruthy()
    expect(headed).toBe(false)
  })
})

describe('damaged files', () => {
  const damaged: Finding = {
    id: 'd', job: 'docs', kind: 'damaged', severity: 'critical', held: false, count: 2, paths: ['a.jpg', 'b.jpg'],
    since: '2027-03-01T03:00:00Z', seen: '2027-03-01T03:00:00Z', open: true,
  }

  function card(finding = damaged) {
    wrap(
      <Places.Provider value={{ jobs: [{ name: 'docs', left: '/home/ada/Docs', right: 'nas:docs' }], drives: [], targets: [] }}>
        <Anomalies listing={{ open: [finding], closed: [] }} job="" refused={{}} onJob={() => undefined} onChanged={() => undefined} />
      </Places.Provider>,
    )
    return document.getElementById('finding-d') as HTMLElement
  }

  const rows = (el: HTMLElement) => within(within(el).getByRole('list')).getAllByRole('listitem')

  afterEach(() => fileCheck.mockReset())

  it('are acknowledged or looked at in the job, with no run on offer', () => {
    const names = within(card()).getAllByRole('button').map((b) => b.textContent?.trim())
    expect(names).toEqual(['Acknowledge', 'Show more', 'Open job'])
  })

  it('are listed with what is wrong with each once the card is open', async () => {
    fileCheck.mockResolvedValue({
      findings: [
        { code: 'contentChanged', path: 'a.jpg', side: 'left' },
        { code: 'unreadable', path: 'b.jpg', side: 'right' },
      ],
    })
    const el = card()
    expect(fileCheck).not.toHaveBeenCalled()
    fireEvent.click(within(el).getByRole('button', { name: 'Show more' }))
    expect(fileCheck).toHaveBeenCalledWith('docs')
    expect((await within(el).findByText('The copy in Docs is damaged')).closest('li')?.textContent).toContain('a.jpg')
    expect(within(el).getByText('The copy in nas cannot be read').closest('li')?.textContent).toContain('b.jpg')
  })

  it('are listed by their paths alone while what is wrong with them is not known', async () => {
    fileCheck.mockRejectedValue(new Error('gone'))
    const el = card()
    fireEvent.click(within(el).getByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(fileCheck).toHaveBeenCalled())
    expect(rows(el).map((li) => li.textContent)).toEqual(['a.jpg', 'b.jpg'])
  })

  it('are all listed, since each one has to be put right by hand', () => {
    fileCheck.mockReturnValue(new Promise(() => undefined))
    const paths = Array.from({ length: 12 }, (_, i) => `photos/${i}.jpg`)
    const el = card({ ...damaged, count: 12, paths })
    fireEvent.click(within(el).getByRole('button', { name: 'Show more' }))
    expect(rows(el)).toHaveLength(12)
  })
})

describe('what the engine learned', () => {
  it('words an unusual run by its figures and offers no run again', () => {
    const odd: Finding = {
      id: 'u', job: 'docs', kind: 'unusual', severity: 'warning', held: false, since: '2027-03-01T03:00:00Z', seen: '', open: true,
      figures: [{ figure: 'deleted', value: 412, low: 0, high: 6 }],
    }
    wrap(<Anomalies listing={{ open: [odd], closed: [] }} job="" refused={{}} onJob={() => undefined} onChanged={() => undefined} />)
    const card = document.getElementById('finding-u') as HTMLElement
    expect(within(card).getByText('Files deleted: 412, usually 0 to 6.')).toBeTruthy()
    expect(within(card).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Acknowledge', 'Open job'])
  })

  it('draws a ring per job that says how far it has learned', async () => {
    learning.mockImplementation(() =>
      Promise.resolve([
        { job: 'docs', runs: 4 },
        { job: 'photos', runs: 50, usual: [] },
      ]),
    )
    wrap(<Anomalies listing={{ open: [], closed: [] }} job="" refused={{}} onJob={() => undefined} onChanged={() => undefined} />)
    expect(await screen.findByRole('button', { name: 'docs · Runs learned from: 4 of 10' })).toBeTruthy()
    const photos = screen.getByRole('button', { name: 'photos · Learned' })
    expect(photos.querySelectorAll('circle.stroke-statusOkSolid')).toHaveLength(10)
    learning.mockImplementation(() => Promise.resolve([]))
  })
})

describe('the history', () => {
  const run = (err: string): Run => ({
    ID: err ? 2 : 1, Job: 'docs', Started: '2027-03-01T03:00:00Z', Finished: '2027-03-01T03:00:00Z',
    Copied: 1, Moved: 0, Trashed: 0, Conflicts: 0, DirsMade: 0, DirsRemoved: 0, Unchanged: 0, Skipped: 0, Err: err,
  })

  it('has no buttons over its list, and filters from the heads', async () => {
    localStorage.setItem('arrowloop.history.lastView', JSON.stringify('files'))
    wrap(<History runs={[run('')]} jobs={[]} closed={null} onFindingChanged={() => undefined} />)
    expect(await screen.findByRole('button', { name: 'Filter by What happened' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Filter by Job' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Filter' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull()
    localStorage.clear()
  })

  it('offers the jobs in the order of the job list, and one only the log knows after them', async () => {
    const listed = ['photos', 'music'].map((name) => ({ name }) as Job)
    wrap(<History runs={[{ ...run(''), Job: 'archive' }]} jobs={listed} closed={null} onFindingChanged={() => undefined} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Filter by Job' }))
    const choices = screen.getAllByRole('radio').map((choice) => choice.textContent)
    expect(choices).toEqual(['All jobs', 'photos', 'music', 'archive'])
    localStorage.clear()
  })

  it('lists the findings closed lately as a third view', () => {
    const closed: Finding = {
      id: 'z', job: 'docs', kind: 'overdue', severity: 'warning', held: false, since: '2027-03-01T03:00:00Z', seen: '', open: false, closed: '2027-03-02T03:00:00Z',
    }
    wrap(<History runs={[]} jobs={[]} closed={[closed]} onFindingChanged={() => undefined} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Findings' }))
    expect(document.getElementById('finding-z')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Filter by Severity' })).toBeTruthy()
    localStorage.clear()
  })

  it('gives every closed finding a card of its own, as Anomalies does', () => {
    const closed = (id: string): Finding => ({
      id, job: 'docs', kind: 'overdue', severity: 'warning', held: false, since: '2027-03-01T03:00:00Z', seen: '', open: false, closed: '2027-03-02T03:00:00Z',
    })
    wrap(<History runs={[]} jobs={[]} closed={[closed('y'), closed('z')]} onFindingChanged={() => undefined} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Findings' }))
    for (const id of ['y', 'z']) {
      const said = document.getElementById(`finding-${id}`)!.querySelector('p')!
      expect(cardOf(said).card?.closest('[id^="finding-"]')?.id).toBe(`finding-${id}`)
      expect(underHeading(said)).toBe(false)
    }
    expect(underHeading(screen.getByRole('columnheader', { name: /Severity/ }))).toBe(false)
    localStorage.clear()
  })

  it('says so on a card without a heading badge when no finding was closed', () => {
    wrap(<History runs={[]} jobs={[]} closed={[]} onFindingChanged={() => undefined} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Findings' }))
    const said = document.querySelector('.glim-empty')!
    expect(cardOf(said).card).toBeTruthy()
    expect(underHeading(said)).toBe(false)
    localStorage.clear()
  })

  it('offers no findings view while Anomalies is switched off', () => {
    wrap(<History runs={[]} jobs={[]} closed={null} onFindingChanged={() => undefined} />)
    expect(screen.queryByRole('tab', { name: 'Findings' })).toBeNull()
    localStorage.clear()
  })

  it('opens on the runs', async () => {
    history.mockImplementation(() => Promise.resolve([run('')]))
    wrap(<History runs={[]} jobs={[]} closed={null} onFindingChanged={() => undefined} />)
    expect(await screen.findByRole('button', { name: /^docs/ })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Runs' }).getAttribute('aria-selected')).toBe('true')
    localStorage.clear()
  })

  it('opens on the runs once after an update, whatever view was left open before', async () => {
    localStorage.setItem('arrowloop.history.view', JSON.stringify('files'))
    history.mockImplementation(() => Promise.resolve([run('')]))
    wrap(<History runs={[]} jobs={[]} closed={null} onFindingChanged={() => undefined} />)
    expect(await screen.findByRole('button', { name: /^docs/ })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Runs' }).getAttribute('aria-selected')).toBe('true')
    localStorage.clear()
  })

  it('opens on the view it was asked for', async () => {
    localStorage.setItem('arrowloop.history.lastView', JSON.stringify('files'))
    wrap(<History runs={[run('')]} jobs={[]} closed={null} onFindingChanged={() => undefined} />)
    expect(await screen.findByRole('button', { name: 'Filter by What happened' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Files' }).getAttribute('aria-selected')).toBe('true')
    localStorage.clear()
  })

  it('shows how long a run took, in its row and in its window', async () => {
    history.mockImplementation(() => Promise.resolve([{ ...run(''), Finished: '2027-03-01T03:12:20Z' }]))
    wrap(<History runs={[run('')]} jobs={[]} closed={null} onFindingChanged={() => undefined} />)
    const row = (await screen.findByRole('button', { name: /^docs/ })).closest('li') as HTMLElement
    expect(within(row).getByText('12 min')).toBeTruthy()
    fireEvent.click(within(row).getByRole('button', { name: /^docs/ }))
    const window = await screen.findByRole('dialog')
    expect(within(window).getByText('Run time')).toBeTruthy()
    expect(within(window).getByText('12 min')).toBeTruthy()
    localStorage.clear()
  })

  it('gives a run still going no length', async () => {
    history.mockImplementation(() => Promise.resolve([{ ...run(''), ID: -1, Finished: '0001-01-01T00:00:00Z', Running: true }]))
    wrap(<History runs={[run('')]} jobs={[]} closed={null} onFindingChanged={() => undefined} />)
    const row = (await screen.findByRole('button', { name: /^docs/ })).closest('li') as HTMLElement
    expect(within(row).getByText('Running')).toBeTruthy()
    expect(within(row).queryByText(/\d+ (s|min|h)$/)).toBeNull()
    localStorage.clear()
  })

  it('says what a run that worked did and why a failed one stopped, and opens a run in a window', async () => {
    localStorage.setItem('arrowloop.history.lastView', JSON.stringify('runs'))
    history.mockImplementation(() => Promise.resolve([run(''), run('boom')]))
    wrap(<History runs={[]} jobs={[]} closed={null} onFindingChanged={() => undefined} />)
    const [worked, failed] = await screen.findAllByRole('button', { name: /^docs/ })
    expect(screen.queryByText('Completed')).toBeNull()
    expect(worked.textContent).toContain('1 copied')
    expect(failed.textContent).toContain('boom')
    expect(failed.textContent).not.toContain('copied')
    fireEvent.click(failed)
    const window = await screen.findByRole('dialog')
    expect(within(window).getByText('boom')).toBeTruthy()
    localStorage.clear()
  })
})
