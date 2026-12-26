// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import type { Job } from '../lib/api'
import { HeldBadge, JobStatusLine } from './JobStatusLine'

afterEach(cleanup)

const camera: Job = {
  name: 'camera',
  left: '/a',
  right: '/b',
  direction: 'leftToRight',
  schedule: '',
  watch: false,
  disabled: false,
  running: false,
  lastSuccess: null,
  recent: [],
  includesNothing: true,
}

describe('JobStatusLine', () => {
  it('warns of a job that takes no files and says why', () => {
    render(<JobStatusLine job={camera} status="empty" />)
    const badge = screen.getByText('Takes no files')
    expect(badge.closest('[title]')?.getAttribute('title')).toMatch(/shared lists this job includes are empty/)
  })
})

describe('the bar of a running job', () => {
  it('stands at the share the engine sends', () => {
    const event = { job: 'camera', phase: 'progress', done: 0, total: 1, share: 0.43 } as const
    const { container } = render(<JobStatusLine job={{ ...camera, running: true }} status="running" event={event} />)
    expect(container.querySelector<HTMLElement>('.glim-meter > span')?.style.width).toBe('43%')
  })
})

describe('HeldBadge', () => {
  it.each([
    ['mobile', 'Waits for wifi'],
    ['roaming', 'Waits until roaming ends'],
    ['otherWifi', 'Waits for one of its wifis'],
    ['unknownWifi', "Can't tell which wifi this is"],
  ] as const)('says what a job held as %s waits for', (held, said) => {
    render(<HeldBadge job={{ ...camera, held }} />)
    expect(screen.getByText(said)).toBeTruthy()
  })

  it('is not there for a job nothing holds', () => {
    const { container } = render(<HeldBadge job={camera} />)
    expect(container.textContent).toBe('')
  })
})
