// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ConnectInfo } from '../../lib/api'

const member = (id: string, approved: boolean) => ({ id, name: id, deployment: 'container' as const, approved, reached: true })

vi.mock('../../lib/api', async (original) => ({
  ...(await original<typeof import('../../lib/api')>()),
  api: {
    connect: () =>
      Promise.resolve({
        members: [member('tower', true), member('stranger', false)],
        away: [{ id: 'laptop', name: 'laptop', deployment: 'desktop', lastSeen: 0 }],
      } as Partial<ConnectInfo>),
  },
}))

import { en } from '../../lib/i18n'
import { setNavPin } from '../../lib/navPins'
import { InstancesTile } from './InstancesTile'

beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe('the Instances tile', () => {
  it('draws the whole page under its card while the page is not in the sidebar', async () => {
    render(<InstancesTile page={<p>the other instances</p>} />)
    expect(screen.getByText('the other instances')).toBeTruthy()
    expect(screen.getByRole('switch', { name: en['settings.showInSidebar'] }).getAttribute('aria-checked')).toBe('false')
    expect(screen.queryByRole('button', { name: en['settings.open'] })).toBeNull()
  })

  it('shows no count of the other instances', async () => {
    render(<InstancesTile page={null} />)
    await act(() => Promise.resolve())
    expect(screen.queryByText(en['instances.title'])).toBeNull()
    expect(screen.queryByText('2')).toBeNull()
  })

  it('pins the page to the sidebar from its switch', () => {
    render(<InstancesTile page={<p>the other instances</p>} />)
    fireEvent.click(screen.getByRole('switch', { name: en['settings.showInSidebar'] }))
    expect(JSON.parse(localStorage.getItem('arrowloop.navPins') ?? '{}')).toMatchObject({ instances: true })
  })

  it('leaves the page to the sidebar once pinned and leads there', () => {
    render(<InstancesTile page={<p>the other instances</p>} />)
    act(() => setNavPin('instances', true))
    expect(screen.queryByText('the other instances')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: en['settings.open'] }))
    expect(window.location.pathname).toBe('/instances')
    window.history.replaceState(null, '', '/')
  })

  it('draws the page alone in a narrow window, which has no sidebar', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    setNavPin('instances', true)
    render(<InstancesTile page={<p>the other instances</p>} />)
    expect(screen.getByText('the other instances')).toBeTruthy()
    expect(screen.queryByRole('switch')).toBeNull()
    vi.unstubAllGlobals()
  })
})
