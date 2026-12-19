import { describe, expect, it } from 'vitest'

import { allTo, canFlip, flipEffect, flippedLanes } from './flip'

const reason = (code: string, side?: string) => ({ code, vars: side ? { side } : undefined, text: '' })

const newRight = { path: 'new.txt', kind: 'copy', from: 'right', to: 'left', reason: reason('newOnSide', 'right') }
const changedLeft = { path: 'report.txt', kind: 'copy', from: 'left', to: 'right', reason: reason('changedOnSide', 'left') }
const deletedLeft = { path: 'gone.txt', kind: 'delete', to: 'right', reason: reason('deletedOnSide', 'left') }
const renamedRight = { path: 'b.txt', kind: 'move', side: 'left', reason: reason('renamedOnSide', 'right') }
const conflict = { path: 'both.txt', kind: 'conflict', reason: reason('changedBoth') }

describe('which rows can be turned around', () => {
  it('turns a new, changed, deleted or renamed file', () => {
    for (const a of [newRight, changedLeft, deletedLeft, renamedRight]) expect(canFlip(a), a.path).toBe(true)
  })

  it('leaves a conflict alone, which keeps its own answer', () => {
    expect(canFlip(conflict)).toBe(false)
    expect(canFlip({ ...conflict, reason: reason('appearedDiffer') })).toBe(false)
  })

  it('leaves what a one-way job rewrote and a folder alone', () => {
    expect(canFlip({ path: 'a', kind: 'delete', to: 'right', reason: reason('mirror', 'left') })).toBe(false)
    expect(canFlip({ path: 'a', kind: 'mkdir', to: 'left', reason: reason('dirNewOnSide', 'right') })).toBe(false)
  })
})

describe('a turned row', () => {
  it('points the other way and says the new file goes to the trash on its side', () => {
    expect(flippedLanes(newRight)).toEqual({ right: 'new', arrow: 'toRight', due: 'trash' })
    expect(flipEffect(newRight)).toEqual({ effect: 'trash', side: 'right' })
  })

  it('says a deleted file comes back on the side it was deleted on', () => {
    expect(flippedLanes(deletedLeft)).toEqual({ left: 'deleted', arrow: 'toLeft', due: 'restore' })
    expect(flipEffect(deletedLeft)).toEqual({ effect: 'restore', side: 'left' })
  })

  it('keeps the marks of an edit and a rename and says what the turned way does to the other side', () => {
    expect(flippedLanes({ ...changedLeft, left: {}, right: {} })).toEqual({ left: 'changed', arrow: 'toLeft', due: 'update' })
    expect(flippedLanes(renamedRight)).toEqual({ right: 'renamed', arrow: 'toRight', due: 'rename' })
    expect(flipEffect(changedLeft)).toBeUndefined()
    expect(flipEffect(renamedRight)).toBeUndefined()
  })
})

describe('everything to one side', () => {
  const rows = [newRight, changedLeft, deletedLeft, renamedRight, conflict]

  it('turns only the rows the other side wins and leaves the rest', () => {
    expect([...allTo(rows, 'left', new Set(), new Set())].sort()).toEqual(['b.txt', 'new.txt'])
    expect([...allTo(rows, 'right', new Set(), new Set())].sort()).toEqual(['gone.txt', 'report.txt'])
  })

  it('turns back a row that already goes the way asked for', () => {
    expect([...allTo(rows, 'left', new Set(['report.txt']), new Set())].sort()).toEqual(['b.txt', 'new.txt'])
  })

  it('leaves a row that was switched off as it is', () => {
    expect([...allTo(rows, 'left', new Set(['gone.txt']), new Set(['new.txt', 'gone.txt']))].sort()).toEqual([
      'b.txt',
      'gone.txt',
    ])
  })
})
