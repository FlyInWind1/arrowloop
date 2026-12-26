// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { RawJob } from '../lib/api'
import { openPart } from '../lib/jobPartForTests'
import { JobForm } from './Editor'

afterEach(cleanup)

const photos: RawJob = { id: 'photos', name: 'Photos', left: '/photos', right: 'cloud:photos', state: 'photos.db' }

function form(job: RawJob) {
  const patch = vi.fn()
  render(<JobForm job={job} others={[]} remotes={[]} patch={patch} />)
  openPart('Transfer')
  return patch
}

const choice = (name: string) => within(screen.getByRole('tablist', { name: 'Compare files' })).getByRole('tab', { name })
const picked = (name: string) => choice(name).getAttribute('aria-selected')

describe('how a job tells that a file changed', () => {
  it('is automatic for a job that says nothing, and for one that says so', () => {
    form(photos)
    expect(picked('Automatic')).toBe('true')
    cleanup()
    form({ ...photos, compareBy: 'auto' })
    expect(picked('Automatic')).toBe('true')
  })

  it('shows and writes going by the size or the content', () => {
    const patch = form({ ...photos, compareBy: 'size' })
    expect(picked('Size only')).toBe('true')
    fireEvent.click(choice('Content only'))
    expect(patch).toHaveBeenLastCalledWith({ compareBy: 'content' })
  })

  it('shows and writes going by the name alone', () => {
    const patch = form({ ...photos, compareBy: 'name' })
    expect(picked('Name only')).toBe('true')
    cleanup()
    const other = form(photos)
    fireEvent.click(choice('Name only'))
    expect(other).toHaveBeenLastCalledWith({ compareBy: 'name' })
    expect(patch).not.toHaveBeenCalled()
  })

  it('leaves the field out of the job file again for the automatic way', () => {
    const patch = form({ ...photos, compareBy: 'content' })
    fireEvent.click(choice('Automatic'))
    expect(patch).toHaveBeenLastCalledWith({ compareBy: undefined })
  })
})
