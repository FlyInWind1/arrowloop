import { describe, expect, it } from 'vitest'

import { runMark, undecided } from './runMark'

const run = { Err: '', Conflicts: 0 }

describe('how a run went', () => {
  it('is fine once somebody chose a side for every conflict', () => {
    expect(runMark({ ...run, Conflicts: 2, Undecided: 0 })).toBe('ok')
  })

  it('is a warning while a conflict still holds both versions', () => {
    expect(runMark({ ...run, Conflicts: 2, Undecided: 1 })).toBe('warn')
  })

  it('is fine when it left files for the next one', () => {
    const left = { ...run, Skipped: 3 }
    expect(runMark(left)).toBe('ok')
  })

  it('is a failure whatever else it left behind', () => {
    expect(runMark({ ...run, Err: 'gone', Conflicts: 2, Undecided: 2, Stopped: true })).toBe('fail')
  })

  it('takes every conflict for undecided where the engine does not say', () => {
    expect(undecided({ ...run, Conflicts: 2 })).toBe(2)
    expect(runMark({ ...run, Conflicts: 2 })).toBe('warn')
  })
})
