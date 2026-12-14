import { describe, expect, it } from 'vitest'

import { actionLanes, laneLine } from './actionLanes'

const reason = (code: string, side?: string) => ({ code, vars: side ? { side } : undefined, text: '' })

describe('what each side shows for a planned change', () => {
  it('marks a file new on the left and sends it right', () => {
    expect(actionLanes({ kind: 'copy', from: 'left', to: 'right', reason: reason('newOnSide', 'left') })).toEqual({
      left: 'new',
      arrow: 'toRight',
    })
  })

  it('marks a file changed on the right and sends it left', () => {
    expect(actionLanes({ kind: 'copy', from: 'right', to: 'left', reason: reason('changedOnSide', 'right') })).toEqual({
      right: 'changed',
      arrow: 'toLeft',
    })
  })

  it('points a deletion at the side that loses the file', () => {
    expect(actionLanes({ kind: 'delete', to: 'right', reason: reason('deletedOnSide', 'left') })).toEqual({
      left: 'deleted',
      arrow: 'toRight',
    })
  })

  it('points a rename at the side that takes it over', () => {
    expect(actionLanes({ kind: 'move', side: 'left', reason: reason('renamedOnSide', 'right') })).toEqual({
      right: 'renamed',
      arrow: 'toLeft',
    })
  })

  it('shows a conflict as changed on both sides with no way decided', () => {
    expect(actionLanes({ kind: 'conflict', reason: reason('changedBoth') })).toEqual({
      left: 'changed',
      right: 'changed',
      arrow: 'conflict',
    })
  })

  it('shows a file that turned up on both sides differently as new on both', () => {
    expect(actionLanes({ kind: 'conflict', reason: reason('appearedDiffer') })).toEqual({
      left: 'new',
      right: 'new',
      arrow: 'conflict',
    })
  })

  it('marks a file edited after the other side deleted it', () => {
    expect(actionLanes({ kind: 'copy', from: 'left', to: 'right', reason: reason('restoredOnSide', 'left') })).toEqual({
      left: 'changed',
      right: 'deleted',
      arrow: 'toRight',
    })
  })

  it('marks folders like files', () => {
    expect(actionLanes({ kind: 'mkdir', to: 'left', reason: reason('dirNewOnSide', 'right') })).toEqual({
      right: 'new',
      arrow: 'toLeft',
    })
    expect(actionLanes({ kind: 'rmdir', to: 'left', reason: reason('dirRemovedOnSide', 'right') })).toEqual({
      right: 'deleted',
      arrow: 'toLeft',
    })
  })

  it('leaves both sides blank where the reason names no change, as a mirror does', () => {
    expect(actionLanes({ kind: 'delete', to: 'right', reason: reason('mirror', 'right') })).toEqual({ arrow: 'toRight' })
  })
})

describe('laneLine', () => {
  const side = (s: string) => (s === 'left' ? 'Phone' : 'NAS')
  const word = (m: string) => m

  it('keeps the first side on the left and puts what happened beside its side', () => {
    expect(laneLine({ left: undefined, right: 'new', arrow: 'toLeft' }, side, word)).toBe('Phone ← NAS (new)')
  })

  it('shows a conflict with a question mark between both changes', () => {
    expect(laneLine({ left: 'changed', right: 'changed', arrow: 'conflict' }, side, word)).toBe(
      'Phone (changed) ? NAS (changed)',
    )
  })
})
