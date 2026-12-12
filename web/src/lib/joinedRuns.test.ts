import { describe, expect, it } from 'vitest'

import type { RunEvent } from './api'
import { engineSpeeds, joinedRuns } from './joinedRuns'

describe('joinedRuns', () => {
  it('gives a run the page heard nothing of the counts the engine keeps', () => {
    expect(joinedRuns({}, [{ job: 'Photos', done: 4, total: 12 }]).Photos).toEqual({
      job: 'Photos', phase: 'progress', done: 4, total: 12, stage: undefined, side: undefined, guess: undefined,
    })
  })

  it('keeps the stage and side of a run still reading its sides', () => {
    expect(joinedRuns({}, [{ job: 'Photos', stage: 'list', side: 'left', done: 120, guess: true }]).Photos)
      .toMatchObject({ stage: 'list', side: 'left', done: 120, guess: true })
  })

  it('leaves a run the stream already counts as it is', () => {
    const heard: Record<string, RunEvent> = { Photos: { job: 'Photos', phase: 'progress', done: 7, total: 12 } }
    expect(joinedRuns(heard, [{ job: 'Photos', done: 5, total: 12 }])).toEqual(heard)
  })

  it('draws no bar for a queued run or a preview', () => {
    expect(joinedRuns({}, [{ job: 'Music', queued: true }, { job: 'Photos', preview: true, done: 3 }])).toEqual({})
  })
})

describe('engineSpeeds', () => {
  it('names the speed of every run that moves something', () => {
    expect(engineSpeeds([
      { job: 'Photos', speed: 320000 },
      { job: 'Music', speed: 0 },
      { job: 'Docs', preview: true, speed: 9 },
    ])).toEqual({ Photos: 320000 })
  })
})
