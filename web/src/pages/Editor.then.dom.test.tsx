// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { RawJob } from '../lib/api'
import { openPart } from '../lib/jobPartForTests'
import { JobForm } from './Editor'

globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

afterEach(cleanup)

const ssd: RawJob = { id: 'ssd', name: 'SSD to HDD', left: '/ssd', right: '/hdd', state: 'ssd.db' }
const others: RawJob[] = [
  { id: 'hdd', name: 'HDD to cloud', left: '/hdd', right: 'b2:backup', state: 'hdd.db' },
  { id: 'photos', name: 'Photos', left: '/photos', right: '/nas', state: 'photos.db' },
]

function form(job: RawJob) {
  const patch = vi.fn()
  render(<JobForm job={job} others={others} remotes={[]} patch={patch} />)
  openPart('When')
  return patch
}

describe('the job a run hands on to', () => {
  it('offers every other job, and none', async () => {
    form(ssd)
    fireEvent.click(screen.getByRole('combobox', { name: 'Then start' }))
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['No other job', 'HDD to cloud', 'Photos'])
  })

  it('keeps the next job by its id, so a rename does not break the chain', async () => {
    const patch = form(ssd)
    fireEvent.click(screen.getByRole('combobox', { name: 'Then start' }))
    fireEvent.click(await screen.findByRole('option', { name: 'HDD to cloud' }))
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith({ then: 'hdd' }))
  })

  it('stands beside the quiet period under one parent, so both fields share a width', () => {
    form(ssd)
    const row = (name: string) => document.querySelector(`[data-glim-label="${name}"]`)
    expect(row('Then start')?.parentElement).toBe(row('Wait per file')?.parentElement)
  })

  it('takes the chain out of the file when set to none', async () => {
    const patch = form({ ...ssd, then: 'hdd' })
    fireEvent.click(screen.getByRole('combobox', { name: 'Then start' }))
    fireEvent.click(await screen.findByRole('option', { name: 'No other job' }))
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith({ then: undefined }))
  })
})
