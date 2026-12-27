// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { RawJob } from '../lib/api'
import { en } from '../lib/i18n.data'
import { openPart } from '../lib/jobPartForTests'
import { JobForm } from './Editor'

afterEach(cleanup)

const photos: RawJob = { id: 'photos', name: 'Photos', left: '/photos', right: '/nas', brakePercent: 30, changePercent: 40, brakeFloor: 15 }

function form(job: RawJob, newJob?: Partial<RawJob>) {
  const patch = vi.fn()
  render(<JobForm job={job} others={[]} remotes={[]} newJob={newJob} patch={patch} />)
  openPart('Deleted files')
  return patch
}

const brake = (name: 'engine.brakePercent' | 'engine.changePercent' | 'engine.brakeFloor') =>
  screen.getByRole<HTMLInputElement>('spinbutton', { name: en[name] })
const row = (field: HTMLElement) => within(field.closest('.glim-field-row') as HTMLElement)
const toggle = (name: 'job.confirmDeletes' | 'engine.emptyGuard') => screen.getByRole('switch', { name: en[name] })

describe("a job's brakes", () => {
  it('shows what the job says and writes a typed value', () => {
    const patch = form(photos)
    expect(brake('engine.brakePercent').value).toBe('30')
    expect(brake('engine.changePercent').value).toBe('40')
    expect(brake('engine.brakeFloor').value).toBe('15')
    fireEvent.change(brake('engine.brakeFloor'), { target: { value: '20' } })
    expect(patch).toHaveBeenLastCalledWith({ brakeFloor: 20 })
  })

  it('shows what a new job starts with where the job says nothing', () => {
    form({ ...photos, brakePercent: undefined, brakeFloor: undefined }, { brakePercent: 25 })
    expect(brake('engine.brakePercent').value).toBe('25')
    expect(brake('engine.brakeFloor').value).toBe('10')
  })

  it('says off at zero', () => {
    form({ ...photos, brakePercent: 0 })
    expect(row(brake('engine.brakePercent')).getByText('off')).toBeTruthy()
    expect(row(brake('engine.changePercent')).queryByText('off')).toBeNull()
  })

  it('switches the confirmed deletions and the guard', () => {
    const patch = form({ ...photos, emptyGuard: false })
    expect(toggle('engine.emptyGuard').getAttribute('aria-checked')).toBe('false')
    fireEvent.click(toggle('engine.emptyGuard'))
    expect(patch).toHaveBeenLastCalledWith({ emptyGuard: true })
    fireEvent.click(toggle('job.confirmDeletes'))
    expect(patch).toHaveBeenLastCalledWith({ confirmDeletes: true })
  })

  it('rests the mass-delete brake while deletions wait to be confirmed, and says why', () => {
    form({ ...photos, confirmDeletes: true })
    expect(brake('engine.brakePercent').disabled).toBe(true)
    expect(brake('engine.brakePercent').value).toBe('30')
    expect(row(brake('engine.brakePercent')).getByText('Off while "Confirm deletions first" is on')).toBeTruthy()
    expect(brake('engine.changePercent').disabled).toBe(false)
  })
})
