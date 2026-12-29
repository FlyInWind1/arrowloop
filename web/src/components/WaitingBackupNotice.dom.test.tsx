// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, type WaitingBackup } from '../lib/api'

let waiting: WaitingBackup | null
const waitingBackup = vi.fn(() => Promise.resolve(waiting))
const restoreWaiting = vi.fn()
const dropWaiting = vi.fn(() => Promise.resolve())

vi.mock('../lib/api', async (actual) => ({
  ...(await actual<typeof import('../lib/api')>()),
  api: { waitingBackup: () => waitingBackup(), restoreWaiting: (p: string) => restoreWaiting(p), dropWaiting: () => dropWaiting() },
}))

import { ToastProvider } from '../lib/toast'
import { WaitingBackupNotice } from './WaitingBackupNotice'

const show = () =>
  render(
    <ToastProvider>
      <WaitingBackupNotice />
    </ToastProvider>,
  )
const LINE = 'BombVault sent back a backup of your settings. To restore it, you need the password ArrowLoop had when it was made, or a recovery code.'

/** Presses the window's button twice, since it asks before it replaces anything. */
async function restoreWith(password: string) {
  const window_ = within(await screen.findByRole('dialog'))
  fireEvent.change(window_.getByLabelText('Password or code'), { target: { value: password } })
  fireEvent.click(window_.getByRole('button', { name: 'Restore settings' }))
  const buttons = window_.getAllByRole('button')
  fireEvent.click(buttons[buttons.length - 1])
}

beforeEach(() => {
  waiting = { app: 'BombVault', device: 'tower', at: '2026-01-02T03:04:05Z' }
  vi.clearAllMocks()
})
afterEach(cleanup)

describe('the notice for a backup that waits for its password', () => {
  it('asks for the password again after a wrong one', async () => {
    restoreWaiting.mockRejectedValue(new ApiError('no', 400, 'backup-password'))
    show()
    expect(await screen.findByText(LINE)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Restore settings' }))
    expect(screen.getByText('The backup from BombVault replaces every job and every setting here.')).toBeTruthy()
    await restoreWith('wrong')
    expect(await screen.findByText(/^That doesn't open this backup\./)).toBeTruthy()
    expect(restoreWaiting).toHaveBeenCalledWith('wrong')
    expect(screen.getByText(LINE)).toBeTruthy()
  })

  it('says that a job is still running', async () => {
    restoreWaiting.mockRejectedValue(new ApiError('busy', 409, 'backup-busy'))
    show()
    await screen.findByText(LINE)
    fireEvent.click(screen.getByRole('button', { name: 'Restore settings' }))
    await restoreWith('right')
    expect(await screen.findByText('A job is running right now. Try again once it has finished.')).toBeTruthy()
  })

  it('throws the backup away with its cross and restores nothing', async () => {
    show()
    await screen.findByText(LINE)
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }))
    await waitFor(() => expect(screen.queryByText(LINE)).toBeNull())
    expect(dropWaiting).toHaveBeenCalledTimes(1)
    expect(restoreWaiting).not.toHaveBeenCalled()
  })

  it('shows up when somebody comes back from the app that brought it', async () => {
    const brought = waiting
    waiting = null
    show()
    await waitFor(() => expect(waitingBackup).toHaveBeenCalledTimes(1))
    expect(screen.queryByText(LINE)).toBeNull()
    waiting = brought
    fireEvent(window, new Event('focus'))
    expect(await screen.findByText(LINE)).toBeTruthy()
  })
})
