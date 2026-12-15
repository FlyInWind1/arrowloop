// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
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

describe('the job part of the window', () => {
  it('holds the name, the group, the colour and the schedule in that order, ahead of "Advanced"', () => {
    form()
    const name = screen.getByRole('textbox', { name: en['edit.name'] })
    const group = screen.getByRole('combobox', { name: en['edit.group'] })
    const colour = screen.getByRole('radiogroup', { name: en['edit.color'] })
    const when = screen.getByRole('tablist', { name: en['edit.schedule'] })
    const advanced = screen.getByRole('button', { name: en['edit.advanced'] })
    for (const [a, b] of [
      [name, group],
      [group, colour],
      [colour, when],
      [when, advanced],
    ]) {
      expect(before(a, b)).toBe(true)
    }
  })

  it('leaves no card of its own for where the job stands in the list', () => {
    form()
    expect(card('In the list')).toBeNull()
  })
})

describe('"Advanced"', () => {
  it('starts with what is synced: empty folders, then the inclusions, then the exclusions', () => {
    form()
    const what = card(en['edit.whatToSync'])!
    expect(what).toBeTruthy()
    const empty = within(what).getByRole('switch', { name: en['edit.emptyDirs'] })
    const include = within(what).getByText(en['edit.ownInclude'])
    const exclude = within(what).getByText(en['edit.ownExclude'])
    expect(before(empty, include)).toBe(true)
    expect(before(include, exclude)).toBe(true)
  })

  it('puts what is synced first, then when, how fast and how', () => {
    form()
    const titles = Array.from(document.querySelectorAll('[data-glim="SubCard"]'), (c) => c.getAttribute('data-glim-title'))
    expect(titles).toEqual([en['edit.whatToSync'], en['edit.schedule'], en['settings.transfer'], en['edit.matching']])
  })

  it('carries empty folders in "What to sync" alone', () => {
    form()
    expect(screen.getAllByRole('switch', { name: en['edit.emptyDirs'] })).toHaveLength(1)
    expect(within(card(en['edit.matching'])!).queryByRole('switch', { name: en['edit.emptyDirs'] })).toBeNull()
  })
})
