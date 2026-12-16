// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { RawJob } from '../lib/api'
import { en } from '../lib/i18n'
import { JobForm } from './Editor'

afterEach(cleanup)

const photos: RawJob = { id: 'photos', name: 'Photos', left: '/photos', right: '/backup/photos', state: 'photos.db', group: 'home' }

function form() {
  render(<JobForm job={photos} others={[]} groups={[{ id: 'home', name: 'Home' }]} remotes={[]} added={false} patch={vi.fn()} />)
}

/** Whether `a` stands before `b` in the page. */
const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

const card = (title: string) => document.querySelector(`[data-glim="SubCard"][data-glim-title="${title}"]`) as HTMLElement | null

/** The sections under the job card that open on their own, by their labels. */
const FOLDS = [en['edit.whatToSync'], en['edit.cardSync']]

/** The body a fold opens, found through the button that opens it. */
const fold = (label: string) => {
  const button = screen.getByRole('button', { name: label })
  return document.getElementById(button.getAttribute('aria-controls')!) as HTMLElement
}

describe('the job part of the window', () => {
  it('holds the name, the group, the colour and the schedule in that order, ahead of the sections', () => {
    form()
    const name = screen.getByRole('textbox', { name: en['edit.name'] })
    const group = screen.getByRole('combobox', { name: en['edit.group'] })
    const colour = screen.getByRole('radiogroup', { name: en['edit.color'] })
    const when = screen.getByRole('tablist', { name: en['edit.schedule'] })
    const first = screen.getByRole('button', { name: en['edit.whatToSync'] })
    for (const [a, b] of [
      [name, group],
      [group, colour],
      [colour, when],
      [when, first],
    ]) {
      expect(before(a, b)).toBe(true)
    }
  })

  it('draws no line between itself and the sections under it', () => {
    form()
    const first = screen.getByRole('button', { name: en['edit.whatToSync'] })
    for (let at: HTMLElement | null = first; at; at = at.parentElement) expect(at.classList.contains('al-job-advanced')).toBe(false)
  })

  it('leaves no card of its own for where the job stands in the list', () => {
    form()
    expect(card('In the list')).toBeNull()
  })
})

describe('the sections under the job card', () => {
  it('stand in their own folds instead of one "Advanced": what to sync first, then sync', () => {
    form()
    expect(screen.queryByRole('button', { name: en['edit.advanced'] })).toBeNull()
    const folds = FOLDS.map((label) => screen.getByRole('button', { name: label }))
    expect(before(folds[0]!, folds[1]!)).toBe(true)
  })

  it('are all shut for a new job and all open for a saved one', () => {
    const { unmount } = render(<JobForm job={photos} remotes={[]} added patch={vi.fn()} />)
    for (const label of FOLDS) expect(screen.getByRole('button', { name: label }).getAttribute('aria-expanded')).toBe('false')
    unmount()
    form()
    for (const label of FOLDS) expect(screen.getByRole('button', { name: label }).getAttribute('aria-expanded')).toBe('true')
  })

  it('open one at a time, leaving the others as they are', async () => {
    render(<JobForm job={photos} remotes={[]} added patch={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: en['edit.cardSync'] }))
    await waitFor(() => expect(screen.getByRole('button', { name: en['edit.cardSync'] }).getAttribute('aria-expanded')).toBe('true'))
    expect(screen.getByRole('button', { name: en['edit.whatToSync'] }).getAttribute('aria-expanded')).toBe('false')
  })

  it('start with what is synced: empty folders, then the inclusions, then the exclusions', () => {
    form()
    const what = fold(en['edit.whatToSync'])
    const empty = within(what).getByRole('switch', { name: en['edit.emptyDirs'] })
    const include = within(what).getByText(en['edit.ownInclude'])
    const exclude = within(what).getByText(en['edit.ownExclude'])
    expect(before(empty, include)).toBe(true)
    expect(before(include, exclude)).toBe(true)
  })

  it('keep when, how fast and how a job syncs together under sync', () => {
    form()
    const sync = fold(en['edit.cardSync'])
    for (const field of [en['edit.quietPeriod'], en['engine.modWindow'], en['edit.reconnectTries']]) {
      expect(within(sync).getAllByText(field).length).toBeGreaterThan(0)
    }
    const titles = Array.from(sync.querySelectorAll('[data-glim="SubCard"]'), (c) => c.getAttribute('data-glim-title'))
    expect(titles).toEqual([en['edit.schedule'], en['settings.transfer'], en['edit.matching']])
  })

  it('carry empty folders in "What to sync" alone', () => {
    form()
    expect(screen.getAllByRole('switch', { name: en['edit.emptyDirs'] })).toHaveLength(1)
    expect(within(fold(en['edit.cardSync'])).queryByRole('switch', { name: en['edit.emptyDirs'] })).toBeNull()
  })
})
