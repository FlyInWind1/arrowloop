// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { BottomBar } from './BottomBar'

const counts = { running: 0, conflicts: 3, trash: 0, findings: 0 }
const extras = { dashboard: false, targets: false, instances: false, anomalies: true }

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('the bottom bar', () => {
  it('holds four places and More', () => {
    render(<BottomBar extras={extras} counts={counts} pathname="/jobs" signOut={false} />)
    const bar = screen.getByRole('navigation')
    expect(within(bar).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
      '/jobs',
      '/conflicts',
      '/history',
      '/settings',
    ])
    expect(within(bar).getByRole('button', { name: 'More' })).toBeTruthy()
  })

  it('stands on the sidebar surface like the rail it replaces', () => {
    render(<BottomBar extras={extras} counts={counts} pathname="/jobs" signOut={false} />)
    const bar = document.querySelector('[data-new="navigation"]') as HTMLElement
    expect(bar.classList.contains('glim-sidebar')).toBe(true)
    expect(bar.className).not.toMatch(/\b(rounded-card|bg-stone-sidebar)\b/)
  })

  it('gives the Overview the first place and moves Settings behind More while it is pinned', () => {
    render(<BottomBar extras={{ ...extras, dashboard: true }} counts={counts} pathname="/dashboard" signOut={false} />)
    const bar = screen.getByRole('navigation')
    expect(within(bar).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
      '/dashboard',
      '/jobs',
      '/conflicts',
      '/history',
    ])
    fireEvent.click(within(bar).getByRole('button', { name: 'More' }))
    expect(within(screen.getByRole('dialog', { name: 'More' })).getByRole('link', { name: 'Settings' })).toBeTruthy()
  })

  it('shows each place behind More as a button of its own, sign out at the top where a password is set', () => {
    render(<BottomBar extras={extras} counts={counts} pathname="/jobs" signOut />)
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const column = screen.getByRole('dialog', { name: 'More' })
    const places = within(column).getAllByRole('link')
    expect(places.map((a) => a.getAttribute('href'))).toEqual(['/anomalies', '/trash', '/targets'])
    for (const place of places) expect(place.parentElement).toBe(column)
    const signOut = within(column).getByRole('button', { name: 'Sign out' })
    expect(signOut.parentElement).toBe(column)
    expect(column.firstElementChild).toBe(signOut)
    expect(within(column).queryByRole('heading')).toBeNull()
    expect(within(column).queryByRole('button', { name: 'Close' })).toBeNull()
  })

  it('opens on the first place even with sign out above it', () => {
    render(<BottomBar extras={extras} counts={counts} pathname="/jobs" signOut />)
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const column = screen.getByRole('dialog', { name: 'More' })
    expect(document.activeElement).toBe(within(column).getByRole('link', { name: 'Anomalies' }))
  })

  it('lets the button nearest the bar rise first and sign out last', () => {
    render(<BottomBar extras={extras} counts={counts} pathname="/jobs" signOut />)
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const column = screen.getByRole('dialog', { name: 'More' })
    const order = (el: HTMLElement) => el.style.getPropertyValue('--rise-i')
    expect(within(column).getAllByRole('link').map(order)).toEqual(['2', '1', '0'])
    expect(order(within(column).getByRole('button', { name: 'Sign out' }))).toBe('3')
  })

  it('starts on the first place, leaves the focus where it is when the bar draws again, and Escape takes it back to More', () => {
    const { rerender } = render(<BottomBar extras={extras} counts={counts} pathname="/jobs" signOut={false} />)
    const more = screen.getByRole('button', { name: 'More' })
    fireEvent.click(more)
    const column = screen.getByRole('dialog', { name: 'More' })
    expect(document.activeElement).toBe(within(column).getByRole('link', { name: 'Anomalies' }))
    const trash = within(column).getByRole('link', { name: 'Trash' })
    trash.focus()
    rerender(<BottomBar extras={extras} counts={{ ...counts, trash: 2 }} pathname="/jobs" signOut={false} />)
    expect(document.activeElement).toBe(trash)
    fireEvent.keyDown(trash, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(more)
  })

  it('shrinks a word that would be cut rather than cutting it, as far as the phone does', () => {
    // jsdom lays nothing out: every word is 90px wide in a 66px slot.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(66)
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.style.fontSize ? 66 : 90
    })
    render(<BottomBar extras={extras} counts={counts} pathname="/jobs" signOut={false} />)
    const word = within(screen.getByRole('navigation')).getByText('Settings')
    expect(word.style.fontSize).toBe('calc(var(--text-meta) * 0.733)')
  })

  it('fills More while one of its pages is open', () => {
    render(<BottomBar extras={extras} counts={counts} pathname="/trash" signOut={false} />)
    expect(screen.getByRole('button', { name: 'More' }).getAttribute('aria-current')).toBe('true')
  })
})
