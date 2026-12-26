// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { RawJob } from '../lib/api'
import { openPart } from '../lib/jobPartForTests'
import { JobForm } from './Editor'

afterEach(cleanup)

const photos: RawJob = { id: 'photos', name: 'Photos', left: '/photos', right: '/backup/photos', state: 'photos.db' }

function form(job: RawJob) {
  const patch = vi.fn()
  render(<JobForm job={job} others={[]} remotes={[]} patch={patch} />)
  openPart('Transfer')
  return patch
}

const tolerance = () => screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Timestamp tolerance' })
const unit = () => screen.getByRole('combobox', { name: /Timestamp tolerance/ }).textContent

describe('how far two timestamps may differ', () => {
  it.each([undefined, '2s'])('is left out for a job with the two seconds of the engine, given as %s', (modWindow) => {
    form({ ...photos, modWindow })
    expect(screen.queryByRole('spinbutton', { name: 'Timestamp tolerance' })).toBeNull()
  })

  it('stays in view when it is set back to two seconds', () => {
    const { rerender } = render(<JobForm job={{ ...photos, modWindow: '3s' }} remotes={[]} patch={vi.fn()} />)
    openPart('Transfer')
    rerender(<JobForm job={{ ...photos, modWindow: '2s' }} remotes={[]} patch={vi.fn()} />)
    expect(tolerance().value).toBe('2')
  })

  it('shows a fraction of a second in milliseconds', () => {
    form({ ...photos, modWindow: '1.5s' })
    expect(tolerance().value).toBe('1500')
    expect(unit()).toContain('milliseconds')
  })

  it('writes an emptied one as none', () => {
    const patch = form({ ...photos, modWindow: '3s' })
    fireEvent.change(tolerance(), { target: { value: '' } })
    expect(patch).toHaveBeenLastCalledWith({ modWindow: '0s' })
  })
})
