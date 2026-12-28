// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ConflictListing, Job, OpenConflict } from '../lib/api'
import { LiveJobs } from '../lib/live'
import { ToastProvider } from '../lib/toast'

const decide = vi.fn((_job: string, decisions: unknown[]) => Promise.resolve({ run: { Skipped: 0 }, decisions }))
const compare = vi.fn((_job: string, _copy: string) => {
  const side = { path: 'a.txt', size: 10, mod: '2027-03-01T03:00:00Z', kind: 'text' }
  return Promise.resolve({ left: { ...side, text: 'old\n' }, right: { ...side, text: 'new\n' } })
})

vi.mock('../lib/api', () => ({
  ApiError: class extends Error {},
  api: {
    decide: (job: string, decisions: unknown[]) => decide(job, decisions),
    compareConflict: (job: string, copy: string) => compare(job, copy),
  },
}))

const { Conflicts } = await import('./Conflicts')

globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

function conflict(plain: string, job = 'docs'): OpenConflict {
  const side = { path: plain, size: 10, mod: '2027-03-01T03:00:00Z' }
  return { job, copy: `${plain}.conflict`, plain, side: 'left', at: '2027-03-01T03:00:00Z', left: side, right: side }
}

const listing: ConflictListing = { conflicts: ['a.txt', 'b.txt', 'c.txt', 'd.txt'].map((p) => conflict(p)), unread: [] }

const docs = { name: 'docs', left: '/home/me/Docs', right: '/srv/backup/Docs' } as Job

function page(conflicts = listing.conflicts, jobs = [docs]) {
  render(
    <ToastProvider>
      <LiveJobs.Provider value={{ jobs, findings: [], conflicted: [], progress: {}, speeds: {}, moving: {}, onSaved: () => undefined }}>
        <Conflicts listing={{ conflicts, unread: [] }} job="" onJob={() => undefined} onChanged={() => undefined} onCheck={() => undefined} />
      </LiveJobs.Provider>
    </ToastProvider>,
  )
}

const card = (name: string) => screen.getByText(name, { selector: 'span' }).closest('li') as HTMLElement
const sideOf = (card: HTMLElement, side: 'left' | 'right') => card.querySelector<HTMLElement>(`[data-side="${side}"]`)!
const keep = (card: HTMLElement, side: 'left' | 'right') =>
  within(sideOf(card, side)).getByRole('button', { name: 'Keep this one' })

afterEach(() => {
  cleanup()
  decide.mockClear()
  compare.mockClear()
})

describe('the conflicts list', () => {
  it('follows the job the address names', () => {
    const both: ConflictListing = { conflicts: [conflict('a.txt'), conflict('song.mp3', 'music')], unread: [] }
    const at = (job: string) => (
      <ToastProvider>
        <Conflicts listing={both} job={job} onJob={() => undefined} onChanged={() => undefined} onCheck={() => undefined} />
      </ToastProvider>
    )
    const { rerender } = render(at('docs'))
    expect(screen.queryAllByText('song.mp3')).toHaveLength(0)
    rerender(at(''))
    expect(screen.queryAllByText('song.mp3').length).toBeGreaterThan(0)
  })

  it('says what went wrong, with a keep button under each side and keeping both below the two', () => {
    page([{ ...conflict('a.txt'), why: 'changedBoth' }])
    const a = card('a.txt')
    expect(within(a).getByText(/Both sides changed this file since the last sync/)).toBeTruthy()
    expect(within(a).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Compare', 'Keep this one', 'Keep this one', 'Keep both files'])
    expect(within(sideOf(a, 'left')).getByText('/home/me/Docs')).toBeTruthy()
    expect(within(sideOf(a, 'right')).getByText('/srv/backup/Docs')).toBeTruthy()
    expect(within(a).getByText('The other version goes to the trash.')).toBeTruthy()
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
  })

  it('shows each conflict in a card of its own, with the job in its head line rather than as a title', () => {
    page([conflict('a.txt'), conflict('b.txt'), conflict('song.mp3', 'music')])
    const cards = ['a.txt', 'b.txt', 'song.mp3'].map(card)
    expect(new Set(cards).size).toBe(3)
    for (const c of cards) expect(within(c).queryByRole('heading')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'docs' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'music' })).toBeNull()
    expect(within(card('a.txt')).getByText(/^docs · Found/)).toBeTruthy()
    expect(within(card('song.mp3')).getByText(/^music · Found/)).toBeTruthy()
  })

  it('keeps the side whose button stands under it', async () => {
    page()
    fireEvent.click(keep(card('b.txt'), 'right'))
    await waitFor(() => expect(decide).toHaveBeenCalled())
    expect(decide.mock.calls[0][1]).toMatchObject([{ copy: 'b.txt.conflict', keep: 'right' }])
  })

  it('fills the keep button of the side that holds the newer version', () => {
    page([{ ...conflict('a.txt'), right: { path: 'a.txt', size: 12, mod: '2027-03-02T03:00:00Z' } }])
    const tone = (side: 'left' | 'right') => keep(card('a.txt'), side).className.split(' ')
    expect(tone('right')).toContain('glim-btn--accent')
    expect(tone('left')).not.toContain('glim-btn--accent')
  })

  it('compares a conflict in a window that keeps the version chosen there', async () => {
    page()
    fireEvent.click(within(card('b.txt')).getByRole('button', { name: 'Compare' }))
    const window = screen.getByRole('dialog', { name: 'Compare' })
    expect(compare).toHaveBeenCalledWith('docs', 'b.txt.conflict')
    await within(window).findByText('new')
    fireEvent.click(within(window).getByRole('button', { name: 'Keep the left version, trash the right' }))
    await waitFor(() => expect(decide).toHaveBeenCalled())
    expect(decide.mock.calls[0][1]).toMatchObject([{ copy: 'b.txt.conflict', keep: 'left' }])
    expect(screen.queryByRole('dialog', { name: 'Compare' })).toBeNull()
  })

  it('keeps both files from the button under the two sides', async () => {
    page()
    fireEvent.click(within(card('c.txt')).getByRole('button', { name: 'Keep both files' }))
    await waitFor(() => expect(decide).toHaveBeenCalled())
    expect(decide.mock.calls[0][1]).toMatchObject([{ copy: 'c.txt.conflict', keep: 'both' }])
  })

  it('marks the side that holds the newer version and names the set-aside copy', () => {
    const newer = {
      ...conflict('a.txt'),
      left: { path: 'a.conflict-left-20270301-030000.txt', size: 10, mod: '2027-03-01T03:00:00Z' },
      right: { path: 'a.txt', size: 12, mod: '2027-03-02T03:00:00Z' },
    }
    page([newer])
    expect(screen.getByText('a.conflict-left-20270301-030000.txt')).toBeTruthy()
    const right = screen.getByText('Right side').parentElement?.parentElement as HTMLElement
    expect(within(right).getByText('Newer')).toBeTruthy()
    const left = screen.getByText('Left side').parentElement?.parentElement as HTMLElement
    expect(within(left).queryByText('Newer')).toBeNull()
  })

  it('gives every conflict shown one answer from the corner, once asked', async () => {
    page()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Keep left for all' }))
    const ask = await screen.findByRole('dialog', { name: 'Keep left for all' })
    expect(ask.textContent).toContain('Conflicts: 4')
    expect(decide).not.toHaveBeenCalled()
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep left for all' }))
    fireEvent.click(screen.getByRole('button', { name: /^Really / }))
    await waitFor(() => expect(decide).toHaveBeenCalled())
    expect(decide.mock.calls[0][1]).toHaveLength(4)
  })

  it('says that the other version is gone for good on a job without a trash', async () => {
    page([conflict('a.txt'), conflict('b.txt')], [{ ...docs, noTrash: true }])
    expect(within(card('a.txt')).getByText('The other version is deleted for good.')).toBeTruthy()
    expect(within(card('a.txt')).queryByText(/trash/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Keep left for all' }))
    const ask = await screen.findByRole('dialog', { name: 'Keep left for all' })
    expect(ask.textContent).toContain('The other version is deleted for good.')
    expect(ask.textContent).not.toContain('trash')
  })

  it('asks before a side is kept on a job without a trash, and keeps both at once', async () => {
    const c = conflict('a.txt')
    page([c], [{ ...docs, noTrash: true }])
    fireEvent.click(keep(card('a.txt'), 'left'))
    const ask = await screen.findByRole('dialog', { name: /^Keep / })
    expect(ask.textContent).toContain('deleted for good')
    expect(decide).not.toHaveBeenCalled()
    fireEvent.click(within(ask).getByRole('button', { name: /^Keep / }))
    fireEvent.click(screen.getByRole('button', { name: /^Really / }))
    await waitFor(() => expect(decide).toHaveBeenCalledWith('docs', [{ copy: c.copy, keep: 'left', left: c.left, right: c.right }]))

    decide.mockClear()
    fireEvent.click(within(card('a.txt')).getByRole('button', { name: 'Keep both files' }))
    await waitFor(() => expect(decide).toHaveBeenCalledWith('docs', [{ copy: c.copy, keep: 'both', left: c.left, right: c.right }]))
  })

  it('names the jobs without a trash where only some of the conflicts shown have one', async () => {
    page([conflict('a.txt'), conflict('song.mp3', 'music')], [docs, { ...docs, name: 'music', noTrash: true }])
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Keep left for all' }))
    const ask = await screen.findByRole('dialog', { name: 'Keep left for all' })
    expect(ask.textContent).toContain('to the trash')
    expect(ask.textContent).toContain('music: Gone for good')
  })

  it('offers no answer for all while one conflict waits', () => {
    render(
      <ToastProvider>
        <Conflicts listing={{ conflicts: [conflict('a.txt')], unread: [] }} job="" onJob={() => undefined} onChanged={() => undefined} onCheck={() => undefined} />
      </ToastProvider>,
    )
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull()
  })

  it('counts the conflicts by kind in fixed tiles, and answers for all of what they show', async () => {
    const mixed: ConflictListing = {
      conflicts: [{ ...conflict('a.txt'), why: 'changedBoth' }, { ...conflict('b.txt'), why: 'changedBoth' }, { ...conflict('c.txt'), why: 'appearedDiffer' }],
      unread: [],
    }
    render(
      <ToastProvider>
        <Conflicts listing={mixed} job="" onJob={() => undefined} onChanged={() => undefined} onCheck={() => undefined} />
      </ToastProvider>,
    )
    const tiles = within(screen.getByRole('group', { name: 'Conflicts' })).getAllByRole('button')
    expect(tiles.map((b) => b.textContent?.replace(/Waiting.*$/, '').replace(/\d+$/, '').trim())).toEqual([
      'All conflicts',
      'Changed on both sides',
      'New on both sides',
      'Other',
    ])
    fireEvent.click(screen.getByRole('button', { name: /^Changed on both sides/ }))
    expect(screen.queryByText('c.txt', { selector: 'span' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Keep left for all' }))
    expect((await screen.findByRole('dialog', { name: 'Keep left for all' })).textContent).toContain('Conflicts: 2')
  })

  it('offers the job filter once on the page, and keeps it once a job is picked', () => {
    const both: ConflictListing = { conflicts: [conflict('a.txt'), conflict('b.txt', 'music'), conflict('c.txt', 'photos')], unread: [] }
    render(
      <ToastProvider>
        <Conflicts listing={both} job="" onJob={() => undefined} onChanged={() => undefined} onCheck={() => undefined} />
      </ToastProvider>,
    )
    expect(screen.getAllByRole('button', { name: 'Filter by Job' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Filter by Job' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('radio', { name: 'photos' }))
    expect(screen.queryByText('a.txt', { selector: 'span' })).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Filter by Job' })).toHaveLength(1)
  })

  it('opens no menu of its own on a right-click', () => {
    page()
    fireEvent.contextMenu(card('a.txt'))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('sorts by file from its head', () => {
    page()
    const names = () => screen.getAllByText(/^[a-d]\.txt$/, { selector: 'span' }).map((s) => s.textContent)
    expect(names()).toEqual(['a.txt', 'b.txt', 'c.txt', 'd.txt'])
    fireEvent.click(screen.getByRole('button', { name: 'File' }))
    expect(names()).toEqual(['d.txt', 'c.txt', 'b.txt', 'a.txt'])
  })

  it('searches the paths once somebody types in the list, and Escape shows them all again', () => {
    page()
    const list = card('a.txt').closest('[tabindex="-1"]') as HTMLElement
    fireEvent.keyDown(list, { key: 'c' })
    const field = screen.getByRole('searchbox') as HTMLInputElement
    expect(field.value).toBe('c')
    expect(screen.getAllByText(/^[a-d]\.txt$/, { selector: 'span' }).map((s) => s.textContent)).toEqual(['c.txt'])
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.getAllByText(/^[a-d]\.txt$/, { selector: 'span' })).toHaveLength(4)
  })

  it('answers one conflict from its own card without opening anything', async () => {
    page()
    fireEvent.click(keep(card('b.txt'), 'left'))
    await waitFor(() => expect(decide).toHaveBeenCalled())
    expect(decide.mock.calls[0][1]).toMatchObject([{ copy: 'b.txt.conflict', keep: 'left' }])
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
