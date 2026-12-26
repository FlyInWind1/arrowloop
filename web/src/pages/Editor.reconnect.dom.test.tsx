// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { RawJob } from '../lib/api'
import { openPart } from '../lib/jobPartForTests'
import { JobForm } from './Editor'

afterEach(cleanup)

const phone: RawJob = { id: 'phone', name: 'Phone to NAS', left: '/phone', right: 'sftp:nas/photos', state: 'phone.db' }

function form(job: RawJob) {
  const patch = vi.fn()
  render(<JobForm job={job} others={[]} remotes={[]} patch={patch} />)
  openPart('Transfer')
  return patch
}

const wait = () => screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Wait after a lost connection' })
const unit = () => screen.getByRole('combobox', { name: /Wait after a lost connection/ }).textContent

describe('how long a run waits for a lost connection', () => {
  it('shows the three minutes of the engine for a job that says nothing', () => {
    form(phone)
    expect(wait().value).toBe('3')
    expect(unit()).toContain('minutes')
  })

  it('shows what the job says', () => {
    form({ ...phone, reconnectFor: '12h0m0s' })
    expect(wait().value).toBe('12')
    expect(unit()).toContain('hours')
  })

  it('writes the wait as the duration the engine reads', () => {
    const patch = form(phone)
    fireEvent.change(wait(), { target: { value: '10' } })
    expect(patch).toHaveBeenLastCalledWith({ reconnectFor: '10m' })
  })

  it('leaves the engine its own wait when cleared or set to the same length', () => {
    const patch = form({ ...phone, reconnectFor: '5m' })
    fireEvent.change(wait(), { target: { value: '' } })
    expect(patch).toHaveBeenLastCalledWith({ reconnectFor: undefined })
    fireEvent.change(wait(), { target: { value: '3' } })
    expect(patch).toHaveBeenLastCalledWith({ reconnectFor: undefined })
  })
})
