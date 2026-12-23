// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { RawJob } from '../lib/api'
import { JobForm } from './Editor'

afterEach(cleanup)

const photos: RawJob = { id: 'photos', name: 'Photos', left: '/photos', right: '/backup/photos', state: 'photos.db' }

function form(job: RawJob) {
  const patch = vi.fn()
  render(<JobForm job={job} others={[]} remotes={[]} added={false} patch={patch} />)
  return patch
}

const tolerance = () => screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Timestamp tolerance' })
const unit = () => screen.getByRole('combobox', { name: /Timestamp tolerance/ }).textContent

describe('how far two timestamps may differ', () => {
  it('shows the two seconds the engine allows a job that says nothing', () => {
    form(photos)
    expect(tolerance().value).toBe('2')
    expect(unit()).toContain('seconds')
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
