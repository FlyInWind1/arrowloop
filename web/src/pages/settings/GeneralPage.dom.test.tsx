// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { WindowSettings } from '../../lib/api'

vi.mock('../../lib/api', async (actual) => ({
  ...(await actual<typeof import('../../lib/api')>()),
  api: {
    settings: () => Promise.resolve({}),
    saveSettings: () => Promise.resolve({}),
    autoBackups: () => Promise.resolve({ on: false, folder: '', files: [], last: null }),
    capabilities: () => Promise.resolve({ window: true, vpn: false, version: 'test' }),
    key: () => Promise.resolve({ sealed: false, readable: false, codes: 0, ownPassword: false }),
    systemLog: () => Promise.resolve([]),
  },
}))
vi.mock('../../lib/toast', () => ({ useToast: () => () => {} }))

const { GeneralPage } = await import('./GeneralPage')

afterEach(cleanup)

const windowSettings: WindowSettings = {
  tray: false,
  closeToTray: false,
  minimiseToTray: false,
  startWithSystem: false,
  canStartWithSystem: true,
  autoUpdate: false,
  updatesFromStore: false,
  shadowAlways: false,
  canShadowAlways: false,
  notOnBattery: false,
  notOnMetered: false,
  canHoldOnPower: false,
}

describe('the General tile', () => {
  it('keeps the window and start switches and leaves updates to the Info tile', () => {
    render(<GeneralPage window={windowSettings} onWindow={() => {}} />)
    expect(screen.getByRole('switch', { name: 'Icon in the notification area' })).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Start with the system' })).toBeTruthy()
    expect(screen.queryByRole('switch', { name: 'Update automatically' })).toBeNull()
    expect(screen.queryByText('Updates come through your software centre')).toBeNull()
  })

  it('offers always allow for open files only where the app has it', () => {
    render(<GeneralPage window={windowSettings} onWindow={() => {}} />)
    expect(screen.queryByRole('switch', { name: 'Copy open files without asking' })).toBeNull()
    cleanup()

    const onWindow = vi.fn()
    render(<GeneralPage window={{ ...windowSettings, canShadowAlways: true }} onWindow={onWindow} />)
    fireEvent.click(screen.getByRole('switch', { name: 'Copy open files without asking' }))
    expect(onWindow).toHaveBeenCalledWith({ ...windowSettings, canShadowAlways: true, shadowAlways: true })
  })

  it('offers to wait for power and an unmetered connection only where the app can tell', () => {
    render(<GeneralPage window={windowSettings} onWindow={() => {}} />)
    expect(screen.queryByRole('switch', { name: 'Wait while on battery' })).toBeNull()
    expect(screen.queryByRole('switch', { name: 'Wait on a metered connection' })).toBeNull()
    cleanup()

    const onWindow = vi.fn()
    const able = { ...windowSettings, canHoldOnPower: true }
    render(<GeneralPage window={able} onWindow={onWindow} />)
    fireEvent.click(screen.getByRole('switch', { name: 'Wait while on battery' }))
    expect(onWindow).toHaveBeenLastCalledWith({ ...able, notOnBattery: true })
    fireEvent.click(screen.getByRole('switch', { name: 'Wait on a metered connection' }))
    expect(onWindow).toHaveBeenLastCalledWith({ ...able, notOnMetered: true })
  })

  it('shows no key of its own, since the settings backup carries it', () => {
    render(<GeneralPage window={windowSettings} onWindow={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Show key' })).toBeNull()
  })
})
