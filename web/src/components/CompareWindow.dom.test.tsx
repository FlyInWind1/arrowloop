// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { OpenConflict } from '../lib/api'
import type { ComparedSide, Comparison } from '../lib/compare'

const compare = vi.fn<(job: string, copy: string) => Promise<Comparison>>()

vi.mock('../lib/api', () => ({
  ApiError: class extends Error {},
  api: { compareConflict: (job: string, copy: string) => compare(job, copy) },
}))

const { CompareWindow } = await import('./CompareWindow')

const conflict: OpenConflict = {
  job: 'docs',
  copy: 'Holidays.conflict-right-20261220-224100.md',
  plain: 'Holidays.md',
  side: 'right',
  at: '2026-12-21T08:00:00Z',
  left: { path: 'Holidays.md', size: 1100, mod: '2026-12-21T08:14:00Z' },
  right: { path: 'Holidays.conflict-right-20261220-224100.md', size: 1200, mod: '2026-12-20T22:41:00Z' },
}

const side = (over: Partial<ComparedSide>): ComparedSide => ({ path: 'Holidays.md', size: 1100, mod: '2026-12-21T08:14:00Z', kind: 'other', ...over })

function open(answer: Comparison | Error, onKeep = vi.fn()) {
  compare.mockImplementation(() => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)))
  render(<CompareWindow conflict={conflict} places={{ left: '/data/Docs', right: 'Cloud: Docs' }} busy={false} onKeep={onKeep} onClose={() => undefined} />)
  return { onKeep, window: screen.getByRole('dialog', { name: 'Compare' }) }
}

afterEach(() => {
  cleanup()
  compare.mockReset()
})

describe('the compare window', () => {
  it('reads both versions of the conflict it was opened for', async () => {
    open({ left: side({ kind: 'text', text: 'a' }), right: side({ kind: 'text', text: 'a' }) })
    await waitFor(() => expect(compare).toHaveBeenCalledWith('docs', 'Holidays.conflict-right-20261220-224100.md'))
  })

  it('lines up two texts, saying which side holds a line the other lacks', async () => {
    const { window } = open({
      left: side({ kind: 'text', text: 'milk\nstart at 15\neggs\n' }),
      right: side({ kind: 'text', text: 'milk\nstart at 16\neggs\nbread\n' }),
    })
    await within(window).findByText('start at 15')
    const row = (text: string) => within(window).getByText(text).closest('[data-kind]') as HTMLElement
    expect(row('start at 15').dataset.kind).toBe('left')
    expect(within(row('start at 15')).getByText('Only on the left')).toBeTruthy()
    expect(row('start at 16').dataset.kind).toBe('right')
    expect(row('bread').dataset.kind).toBe('right')
    expect(row('milk').dataset.kind).toBe('same')
    expect(within(window).getByText('/data/Docs')).toBeTruthy()
    expect(within(window).getByText('Cloud: Docs')).toBeTruthy()
  })

  it('folds long runs of equal lines and opens them on a click', async () => {
    const same = Array.from({ length: 20 }, (_, i) => `same ${i}`)
    const { window } = open({
      left: side({ kind: 'text', text: [...same, 'old'].join('\n') }),
      right: side({ kind: 'text', text: [...same, 'new'].join('\n') }),
    })
    const fold = await within(window).findByRole('button', { name: 'Equal lines: 17' })
    expect(within(window).queryByText('same 0')).toBeNull()
    fireEvent.click(fold)
    expect(within(window).getByText('same 0')).toBeTruthy()
    expect(within(window).getByRole('button', { name: 'Fold the equal lines' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('says so when both texts hold the same lines', async () => {
    const { window } = open({ left: side({ kind: 'text', text: 'a\r\nb' }), right: side({ kind: 'text', text: 'a\nb' }) })
    expect(await within(window).findByText('Both versions hold the same lines.')).toBeTruthy()
  })

  it('sets two pictures next to each other', async () => {
    const { window } = open({
      left: side({ kind: 'picture', picture: 'data:image/png;base64,TEFGVA==' }),
      right: side({ kind: 'picture', picture: 'data:image/png;base64,UklHSFQ=' }),
    })
    const left = await within(window).findByRole('img', { name: 'Left side' })
    expect(left.getAttribute('src')).toBe('data:image/png;base64,TEFGVA==')
    expect(within(window).getByRole('img', { name: 'Right side' }).getAttribute('src')).toBe('data:image/png;base64,UklHSFQ=')
  })

  it('shows only the details of a file that has no lines, marking what differs', async () => {
    const { window } = open({
      left: side({ path: 'bill.pdf', size: 284000 }),
      right: side({ path: 'bill.conflict-right-20261220-224100.pdf', size: 291000, mod: '2026-12-20T09:47:00Z' }),
    })
    expect(await within(window).findByText(/cannot be compared line by line/)).toBeTruthy()
    const table = within(window).getByRole('table')
    expect(within(table).getByText('bill.pdf')).toBeTruthy()
    expect(within(table).getByText('bill.conflict-right-20261220-224100.pdf')).toBeTruthy()
    expect(within(table).getAllByRole('row')).toHaveLength(4)
    expect(table.querySelectorAll('mark').length).toBeGreaterThanOrEqual(4)
  })

  it('says a version is too large to compare and still shows the details', async () => {
    const { window } = open({ left: side({ kind: 'text', text: 'short' }), right: side({ kind: 'text', tooLarge: true, limit: 2 << 20, size: 800 << 20 }) })
    expect(await within(window).findByText('Too large to compare. You see only the details.')).toBeTruthy()
    expect(within(window).getByRole('table')).toBeTruthy()
    expect(within(window).queryByText('short')).toBeNull()
  })

  it('says why the versions could not be read and still lets a version be kept', async () => {
    const { window, onKeep } = open(new Error('the server did not answer'))
    expect(await within(window).findByText(/the server did not answer/)).toBeTruthy()
    fireEvent.click(within(window).getByRole('button', { name: 'Keep both files' }))
    expect(onKeep).toHaveBeenCalledWith('both')
  })

  it('keeps a version from the buttons at its foot', async () => {
    const { window, onKeep } = open({ left: side({ kind: 'text', text: 'a' }), right: side({ kind: 'text', text: 'b' }) })
    await within(window).findByText('a')
    const buttons = within(window).getAllByRole('button').map((b) => b.textContent?.trim())
    expect(buttons.slice(-4)).toEqual(['Close', 'Keep the left version, trash the right', 'Keep both files', 'Keep the right version, trash the left'])
    fireEvent.click(within(window).getByRole('button', { name: 'Keep the right version, trash the left' }))
    expect(onKeep).toHaveBeenCalledWith('right')
  })
})
