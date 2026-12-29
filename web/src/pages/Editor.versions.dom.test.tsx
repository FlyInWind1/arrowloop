// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { RawJob } from '../lib/api'
import { openPart } from '../lib/jobPartForTests'
import { JobForm } from './Editor'

afterEach(cleanup)

function versions(keepVersions?: number) {
  const patch = vi.fn()
  const job: RawJob = { id: 'photos', name: 'Photos', left: '/photos', right: '/nas', keepVersions }
  render(<JobForm job={job} others={[]} remotes={[]} patch={patch} />)
  openPart('Deleted files')
  return { patch, field: screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Old versions per file' }) }
}

describe("a job's old versions", () => {
  it('keeps none until told to, and writes how many to keep', () => {
    const { patch, field } = versions()
    expect(field.value).toBe('0')
    fireEvent.change(field, { target: { value: '5' } })
    expect(patch).toHaveBeenLastCalledWith({ keepVersions: 5 })
  })

  it('takes the setting out of the file at zero', () => {
    const { patch, field } = versions(5)
    expect(field.value).toBe('5')
    fireEvent.change(field, { target: { value: '0' } })
    expect(patch).toHaveBeenLastCalledWith({ keepVersions: undefined })
  })
})
