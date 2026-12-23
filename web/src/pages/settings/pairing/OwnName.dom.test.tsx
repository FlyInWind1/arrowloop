// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ConnectInfo } from '../../../lib/api'

const answers: ((g: ConnectInfo) => void)[] = []
vi.mock('../../../lib/api', async (original) => ({
  ...(await original<typeof import('../../../lib/api')>()),
  api: { renameInstance: () => new Promise<ConnectInfo>((resolve) => answers.push(resolve)) },
}))

const { OwnName } = await import('./OwnName')

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  answers.length = 0
})

const group = { name: 'tower', fingerprint: '' } as ConnectInfo

function Page() {
  const [g, setG] = useState(group)
  return <OwnName group={g} inFortress={false} onGroup={setG} onRefresh={() => {}} />
}

describe('the name of this instance', () => {
  it('keeps what is being typed when an earlier name comes back saved', async () => {
    vi.useFakeTimers()
    render(<Page />)
    const box = screen.getByRole('textbox') as HTMLInputElement

    fireEvent.change(box, { target: { value: 'Kitchen' } })
    await act(async () => {
      vi.advanceTimersByTime(800)
    })
    fireEvent.change(box, { target: { value: 'Kitchen PC' } })
    await act(async () => {
      answers[0]({ ...group, name: 'Kitchen' })
      await vi.runOnlyPendingTimersAsync()
    })

    expect(box.value).toBe('Kitchen PC')
  })

  it('follows the saved name once typing has settled', async () => {
    vi.useFakeTimers()
    render(<Page />)
    const box = screen.getByRole('textbox') as HTMLInputElement

    fireEvent.change(box, { target: { value: 'kitchen' } })
    await act(async () => {
      vi.advanceTimersByTime(800)
    })
    await act(async () => {
      answers[0]({ ...group, name: 'Kitchen' })
      await vi.runOnlyPendingTimersAsync()
    })

    expect(box.value).toBe('Kitchen')
  })
})
