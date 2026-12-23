// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { BottomBar } from './BottomBar'

const counts = { running: 0, conflicts: 3, trash: 0, findings: 0 }
const extras = { dashboard: false, targets: false, instances: false, anomalies: true }

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('the bottom bar', () => {
  it('holds the places and nothing that opens more of them', () => {
    render(<BottomBar extras={{ ...extras, dashboard: true }} counts={counts} pathname="/jobs" />)
    const bar = screen.getByRole('navigation')
    expect(within(bar).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/dashboard', '/jobs', '/conflicts', '/history'])
    expect(within(bar).queryByRole('button')).toBeNull()
  })

  it('stands on the sidebar surface like the rail it replaces', () => {
    render(<BottomBar extras={extras} counts={counts} pathname="/jobs" />)
    const bar = document.querySelector('[data-new="navigation"]') as HTMLElement
    expect(bar.classList.contains('glim-sidebar')).toBe(true)
    expect(bar.className).not.toMatch(/\b(rounded-card|bg-stone-sidebar)\b/)
  })

  it('shows each place as its glyph alone, whatever the labels are set to, and keeps the word as its name', () => {
    document.documentElement.setAttribute('data-labels-bottombar', 'text')
    render(<BottomBar extras={extras} counts={counts} pathname="/jobs" />)
    const bar = screen.getByRole('navigation')
    const history = within(bar).getByRole('link', { name: 'History' })
    expect(history.querySelector('svg')).toBeTruthy()
    expect(within(history).getByText('History').className).toContain('sr-only')
    expect(history.getAttribute('title')).toBe('History')
    expect(within(bar).getByRole('link', { name: 'Conflicts, 3' })).toBeTruthy()
    document.documentElement.removeAttribute('data-labels-bottombar')
  })
})
