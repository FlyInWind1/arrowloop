// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/api', async (original) => ({
  ...(await original<typeof import('../../lib/api')>()),
  api: {
    settings: () => Promise.resolve({ shares: [{ id: 'photos', name: 'Photos', path: '/mnt/photos', write: false }] }),
  },
}))

import { en } from '../../lib/i18n'
import { setNavPin } from '../../lib/navPins'
import { useSharedFoldersHere } from './SharesCard'
import { TargetsTile } from './TargetsTile'

/** Stands in for the Targets page, listing the shared folders it is handed. */
function Page() {
  const shared = useSharedFoldersHere()
  return <p>every target{shared?.shares?.map((s) => `, ${s.name}`)}</p>
}

beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe('the Targets tile', () => {
  it('hands the shared folders to the page, which lists them among the targets', async () => {
    render(<TargetsTile page={<Page />} shares />)
    expect(await screen.findByText('every target, Photos')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: new RegExp(`^${en['shares.title']}`) })).toBeNull()
  })

  it('keeps the shared folders once the page moves to the sidebar', async () => {
    setNavPin('targets', true)
    render(<TargetsTile page={<p>every target</p>} shares />)
    expect(await screen.findByRole('heading', { name: new RegExp(`^${en['shares.title']}`) })).toBeTruthy()
    expect(screen.queryByText('every target')).toBeNull()
  })

  it('shares nothing where the engine cannot pair', () => {
    render(<TargetsTile page={<Page />} shares={false} />)
    expect(screen.getByText('every target')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: new RegExp(`^${en['shares.title']}`) })).toBeNull()
  })

  it('holds nothing but the switch until the page moves to the sidebar, and then the way there', () => {
    render(<TargetsTile page={<Page />} shares={false} />)
    const card = () => screen.getByRole('switch').closest('[data-glim="Card"]') as HTMLElement
    expect(within(card()).queryByText(en['nav.targets'])).toBeNull()
    expect(within(card()).queryByText(en['targets.drives'])).toBeNull()
    act(() => setNavPin('targets', true))
    expect(within(card()).getByRole('button', { name: en['settings.open'] })).toBeTruthy()
  })

  it('draws the page alone in a narrow window, which has no sidebar', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    setNavPin('targets', true)
    render(<TargetsTile page={<p>every target</p>} shares={false} />)
    expect(screen.getByText('every target')).toBeTruthy()
    expect(screen.queryByRole('switch')).toBeNull()
    vi.unstubAllGlobals()
  })
})
