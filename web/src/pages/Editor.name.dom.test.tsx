// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { JobForm } from './Editor'

globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

afterEach(cleanup)

const photos = { id: 'photos', name: 'Photos', left: '/photos', right: '/nas', state: 'photos.db' }

function form(name: string) {
  const job = { id: 'ssd', name, left: '/ssd', right: '/hdd', state: 'ssd.db' }
  render(<JobForm job={job} others={[photos]} remotes={[]} patch={vi.fn()} />)
}

describe('the name of a job', () => {
  it('says when another job already has it', () => {
    form('Photos')
    expect(screen.getByRole('alert').textContent).toBe('Another job already has this name.')
  })

  it('says nothing about a name of its own', () => {
    form('SSD to HDD')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
