// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { RecentRun } from './RecentRun'
import type { Run } from '../lib/api'

afterEach(cleanup)

const at = new Date().toISOString()
const run = (over: Partial<Run>): Run => ({
  ID: 7, Job: 'photos', Started: at, Finished: at, Copied: 0, Moved: 0, Trashed: 0, Conflicts: 0,
  DirsMade: 0, DirsRemoved: 0, Unchanged: 5, Skipped: 0, Err: '', ...over,
})

describe('the tile before a run', () => {
  it.each([
    ['ok', 'Completed', {}],
    ['warn', 'conflicts: 2', { Copied: 3, Conflicts: 2 }],
    ['fail', 'Failed', { Err: 'unreachable', Conflicts: 1 }],
    ['stopped', 'Stopped', { Stopped: true }],
  ] as const)('says %s as "%s"', (state, name, over) => {
    render(<RecentRun run={run(over)} />)
    const tile = screen.getByRole('img')
    expect(tile.dataset.run).toBe(state)
    expect(tile.getAttribute('aria-label')).toBe(name)
  })
})
