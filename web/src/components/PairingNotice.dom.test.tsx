// @vitest-environment jsdom
import { restoreNotices } from '@glimstone/core'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api, type ConnectInfo } from '../lib/api'
import { PairedFilesNotice } from './PairingNotice'

afterEach(() => {
  cleanup()
  restoreNotices()
  localStorage.clear()
  vi.restoreAllMocks()
})

function group(members: number): ConnectInfo {
  return {
    active: members > 0,
    members: Array.from({ length: members }, (_, i) => ({
      id: `m${i}`,
      name: `pc${i}`,
      deployment: 'desktop' as const,
      approved: true,
      reached: true,
    })),
    away: [],
  } as unknown as ConnectInfo
}

const text = /pick Paired device as the target/

describe('the pairing note in the job editor', () => {
  it('points a paired instance to the paired device target', async () => {
    vi.spyOn(api, 'connect').mockResolvedValue(group(1))
    render(<PairedFilesNotice />)
    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'How it works' }).getAttribute('href')).toContain('devices/pairing/#share')
  })

  it('says nothing on an instance without a group', async () => {
    const asked = vi.spyOn(api, 'connect').mockResolvedValue(group(0))
    render(<PairedFilesNotice />)
    await waitFor(() => expect(asked).toHaveBeenCalled())
    expect(screen.queryByText(text)).toBeNull()
  })

  it('stays away once closed', async () => {
    vi.spyOn(api, 'connect').mockResolvedValue(group(2))
    render(<PairedFilesNotice />)
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss notice' }))
    expect(screen.queryByText(text)).toBeNull()

    cleanup()
    render(<PairedFilesNotice />)
    await waitFor(() => expect(api.connect).toHaveBeenCalledTimes(2))
    expect(screen.queryByText(text)).toBeNull()
  })

  it('stays away where an earlier visit closed it', async () => {
    localStorage.setItem('glim-notice-paired-files', '1')
    const asked = vi.spyOn(api, 'connect').mockResolvedValue(group(1))
    render(<PairedFilesNotice />)
    await waitFor(() => expect(asked).toHaveBeenCalled())
    expect(screen.queryByText(text)).toBeNull()
  })
})
