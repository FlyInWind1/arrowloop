// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const signOutHere = vi.fn()
vi.mock('../lib/signIn', () => ({ signOutHere: () => signOutHere() }))

import { TopBar } from './TopBar'

const extras = { dashboard: true, targets: false, instances: false, anomalies: true }
const bar = (pathname: string, signOut = false) => <TopBar extras={extras} pathname={pathname} signOut={signOut} />

beforeEach(() => window.history.replaceState(null, '', '/'))
afterEach(cleanup)

describe('the title row of a narrow window', () => {
  it('names each place of the bar and opens the settings with the gear at its end', () => {
    render(bar('/conflicts'))
    expect(screen.getByRole('heading', { name: 'Conflicts' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(window.location.pathname).toBe('/settings')
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
  })

  it('leads from the settings back to the place they were opened from', () => {
    const { rerender } = render(bar('/history'))
    rerender(bar('/settings'))
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(window.location.pathname).toBe('/history')
  })

  it('still leads there after a page of the settings', () => {
    const { rerender } = render(bar('/history'))
    for (const path of ['/settings', '/trash', '/settings']) rerender(bar(path))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(window.location.pathname).toBe('/history')
  })

  it('leads from the trash back to where it was opened, the settings for a bookmark', () => {
    const { rerender, unmount } = render(bar('/dashboard'))
    rerender(bar('/trash'))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(window.location.pathname).toBe('/dashboard')
    unmount()
    render(bar('/anomalies'))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(window.location.pathname).toBe('/settings')
  })

  it('draws its buttons as glyphs without a ground', () => {
    const { rerender } = render(bar('/dashboard'))
    const bare = (name: string) => screen.getByRole('button', { name }).classList.contains('glim-btn-bare')
    expect(bare('Settings')).toBe(true)
    rerender(bar('/settings', true))
    expect(bare('Back')).toBe(true)
    expect(bare('Sign out')).toBe(true)
  })

  it('stays away from pages with a head of their own', () => {
    const { container, rerender } = render(bar('/jobs/Photos'))
    expect(container.textContent).toBe('')
    rerender(bar('/settings/look'))
    expect(container.textContent).toBe('')
  })

  it('offers to sign out on the settings, where a password is set', () => {
    const { rerender } = render(bar('/settings'))
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
    rerender(bar('/settings', true))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(signOutHere).toHaveBeenCalled()
  })
})
