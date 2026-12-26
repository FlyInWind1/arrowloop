import { describe, expect, it } from 'vitest'

import type { RunEvent } from './api'
import { engineSpeeds, joinedRuns, movedShare } from './joinedRuns'

describe('joinedRuns', () => {
  it('gives a run the page heard nothing of the counts the engine keeps', () => {
    expect(joinedRuns({}, [{ job: 'Photos', done: 4, total: 12 }]).Photos).toEqual({
      job: 'Photos', phase: 'progress', done: 4, total: 12, share: undefined, stage: undefined, side: undefined, guess: undefined,
    })
  })

  it('keeps the stage and side of a run still reading its sides', () => {
    expect(joinedRuns({}, [{ job: 'Photos', stage: 'list', side: 'left', done: 120, guess: true }]).Photos)
      .toMatchObject({ stage: 'list', side: 'left', done: 120, guess: true })
  })

  it('starts at the share the engine has reached inside a large file', () => {
    expect(joinedRuns({}, [{ job: 'Photos', total: 1, share: 0.6 }]).Photos).toMatchObject({ done: 0, total: 1, share: 0.6 })
  })

  it('leaves a run the stream already counts as it is', () => {
    const heard: Record<string, RunEvent> = { Photos: { job: 'Photos', phase: 'progress', done: 7, total: 12 } }
    expect(joinedRuns(heard, [{ job: 'Photos', done: 5, total: 12 }])).toEqual(heard)
  })

  it('draws no bar for a queued run or a preview', () => {
    expect(joinedRuns({}, [{ job: 'Music', queued: true }, { job: 'Photos', preview: true, done: 3 }])).toEqual({})
  })
})

describe('movedShare', () => {
  const heard: Record<string, RunEvent> = { Photos: { job: 'Photos', phase: 'progress', done: 0, total: 1, share: 0.2 } }

  it('moves a run on between two finished files', () => {
    expect(movedShare(heard, { job: 'Photos', phase: 'moving', share: 0.3 }).Photos).toEqual({ ...heard.Photos, share: 0.3 })
  })

  it('returns the same object when nothing moved or the run is not counted yet', () => {
    expect(movedShare(heard, { job: 'Photos', phase: 'moving', share: 0.2 })).toBe(heard)
    expect(movedShare(heard, { job: 'Music', phase: 'moving', share: 0.5 })).toBe(heard)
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
