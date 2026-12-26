// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { RawJob } from '../lib/api'
import { HostContext, type Host } from '../lib/host'
import { en } from '../lib/i18n'
import { openPart } from '../lib/jobPartForTests'
import { JobForm } from './Editor'

// jsdom knows no popovers.
beforeAll(() => {
  HTMLElement.prototype.showPopover = () => {}
  HTMLElement.prototype.hidePopover = () => {}
})
afterEach(cleanup)

const photos: RawJob = { id: 'photos', name: 'Photos', left: '/photos', right: '/backup/photos', state: 'photos.db', group: 'home' }

function form(job: RawJob = photos) {
  const patch = vi.fn()
  render(<JobForm job={job} sides={<p>sides</p>} groups={[{ id: 'home', name: 'Home' }]} remotes={[]} patch={patch} />)
  return patch
}

/** Whether `a` stands before `b` in the page. */
const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

const tabs = () => within(screen.getByRole('tablist', { name: en['nav.settings'] })).getAllByRole('tab')

/** What each tab says, its name and how it is set. */
const said = () => tabs().map((tab) => [...tab.querySelectorAll('.block')].map((el) => el.textContent))

describe('the head of a job', () => {
  it('holds the name, the group and the colour, ahead of the sides and the parts', () => {
    form()
    const inOrder = [
      screen.getByRole('textbox', { name: en['edit.name'] }),
      screen.getByRole('combobox', { name: en['edit.group'] }),
      screen.getByRole('button', { name: en['edit.color'] }),
      screen.getByText('sides'),
      tabs()[0]!,
    ]
    for (let i = 1; i < inOrder.length; i++) expect(before(inOrder[i - 1]!, inOrder[i]!)).toBe(true)
  })

  it('offers a colour to a job without a group too', () => {
    form({ ...photos, group: undefined })
    fireEvent.click(screen.getByRole('button', { name: en['edit.color'] }))
    expect(screen.getByRole('radiogroup', { name: en['edit.color'], hidden: true })).toBeTruthy()
  })
})

describe('the parts of a job', () => {
  it('say on their tabs how a two-way job is set', () => {
    form()
    expect(said()).toEqual([
      ['What happens', 'Both ways'],
      ['When', 'Manually'],
      ['Which files', 'All files'],
      ['Deleted files', 'Into the trash'],
      ['Transfer', '4 at once'],
    ])
  })

  it('follow the job in what their tabs say', () => {
    form({ ...photos, direction: 'leftToRight', mode: 'mirror', schedule: '0 3 * * *', exclude: ['*.tmp', '*.part'], includeSets: ['Photos'], noTrash: true, transfers: 8 })
    expect(said().map(([, value]) => value)).toEqual(['Mirror', 'Daily at 03:00', 'Rules: 3', 'Gone for good', '8 at once'])
  })

  it('open one at a time, what happens first', () => {
    form()
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
    expect(within(screen.getByRole('tabpanel')).getByRole('radiogroup', { name: en['mode.label'] })).toBeTruthy()
    const panel = openPart('Transfer')
    expect(screen.getAllByRole('tabpanel')).toEqual([panel])
  })

  it('walk with the arrow keys', () => {
    form()
    const [first, second] = tabs()
    first!.focus()
    fireEvent.keyDown(first!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(second)
    expect(second!.getAttribute('aria-selected')).toBe('true')
  })

  it.each([
    ['When', ['edit.when', 'edit.quietPeriod', 'edit.runAtStart', 'edit.then']],
    ['Which files', ['edit.inclusions', 'edit.exclude', 'edit.emptyDirs', 'edit.links', 'edit.metadata']],
    ['Deleted files', ['edit.trash', 'edit.newerWins']],
    ['Transfer', ['engine.transfers', 'engine.compareBy', 'edit.reconnectFor', 'edit.ignoreDenied', 'edit.checkAfterRun']],
  ] as const)('keep under %s what belongs there, in that order', (part, fields) => {
    form()
    const panel = openPart(part)
    const at = fields.map((field) => within(panel).getAllByText(en[field])[0]!)
    for (let i = 1; i < at.length; i++) expect(before(at[i - 1]!, at[i]!), fields[i]).toBe(true)
  })

  it('ask a job with a source how old a file must be, and only a two-way one whether the newer version wins', () => {
    form({ ...photos, direction: 'leftToRight' })
    const panel = openPart('Deleted files')
    expect(within(panel).getAllByText(en['edit.minAge']).length).toBeGreaterThan(0)
    expect(within(panel).queryByText(en['edit.newerWins'])).toBeNull()
  })

  it('leave the trash of another instance to its owner', () => {
    render(
      <HostContext.Provider value={{ name: 'NAS', excludeSets: () => Promise.resolve([]) } as unknown as Host}>
        <JobForm job={photos} remotes={[]} patch={vi.fn()} />
      </HostContext.Provider>,
    )
    expect(said()[3]).toEqual(['Deleted files'])
    expect(within(openPart('Deleted files')).queryByText(en['edit.trash'])).toBeNull()
  })

  it('show no field for the letter case and the state file', () => {
    form({ ...photos, foldCase: true })
    expect(screen.queryByDisplayValue('photos.db')).toBeNull()
    expect(screen.queryByText('Upper and lower case in names')).toBeNull()
  })
})

describe('the mode of a job', () => {
  it('takes a two-way job to a one-way mode and back, with the fields the file needs', () => {
    const patch = form({ ...photos, minAgeDays: 3 })
    fireEvent.click(screen.getByRole('radio', { name: en['mode.move'] }))
    expect(patch).toHaveBeenLastCalledWith({ direction: 'leftToRight', mode: 'move' })
    fireEvent.click(screen.getByRole('radio', { name: en['direction.both'] }))
    expect(patch).toHaveBeenLastCalledWith({ direction: 'both', mode: 'sync', minAgeDays: undefined })
  })
})
