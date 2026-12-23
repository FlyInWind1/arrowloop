// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { RawJob } from '../lib/api'
import { JobForm } from './Editor'

afterEach(cleanup)

const phone: RawJob = { id: 'phone', name: 'Phone to NAS', left: '/phone', right: 'sftp:nas/photos', state: 'phone.db' }

function form(job: RawJob) {
  const patch = vi.fn()
  render(<JobForm job={job} others={[]} remotes={[]} added={false} patch={patch} />)
  return patch
}

const tries = () => screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Tries after a lost connection' })
const pause = () => screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Longest pause between tries' })

describe('how long a run waits for a lost connection', () => {
  it('shows six tries up to a minute apart for a job that says nothing', () => {
    form(phone)
    expect(tries().value).toBe('6')
    expect(pause().value).toBe('1')
    expect(screen.getByRole('combobox', { name: /Longest pause between tries/ }).textContent).toContain('minutes')
  })

  it('shows what the job says', () => {
    form({ ...phone, reconnectTries: 20, reconnectPause: '10m0s' })
    expect(tries().value).toBe('20')
    expect(pause().value).toBe('10')
  })

  it('writes the tries typed', () => {
    const patch = form(phone)
    fireEvent.change(tries(), { target: { value: '3' } })
    expect(patch).toHaveBeenLastCalledWith({ reconnectTries: 3 })
  })

  it('writes the longest pause as the duration the engine reads', () => {
    const patch = form(phone)
    fireEvent.change(pause(), { target: { value: '10' } })
    expect(patch).toHaveBeenLastCalledWith({ reconnectPause: '10m' })
  })

  it('leaves a cleared pause to the engine', () => {
    const patch = form({ ...phone, reconnectPause: '5m' })
    fireEvent.change(pause(), { target: { value: '0' } })
    expect(patch).toHaveBeenLastCalledWith({ reconnectPause: undefined })
  })
})
