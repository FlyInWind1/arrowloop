import { describe, expect, it } from 'vitest'

import { actionLanes, dueSide, laneLine } from './actionLanes'

const reason = (code: string, side?: string) => ({ code, vars: side ? { side } : undefined, text: '' })

describe('what each side shows for a planned change', () => {
  it('marks a file new on the left and says the right side gets a copy', () => {
    expect(actionLanes({ kind: 'copy', from: 'left', to: 'right', reason: reason('newOnSide', 'left') })).toEqual({
      left: 'new',
      arrow: 'toRight',
      due: 'copy',
    })
  })

  it('marks a file changed on the right and says the left side gets it updated', () => {
    expect(
      actionLanes({ kind: 'copy', from: 'right', to: 'left', reason: reason('changedOnSide', 'right'), left: {}, right: {} }),
    ).toEqual({ right: 'changed', arrow: 'toLeft', due: 'update' })
  })

  it('says the side a deletion points at loses the file', () => {
    expect(actionLanes({ kind: 'delete', to: 'right', reason: reason('deletedOnSide', 'left') })).toEqual({
      left: 'deleted',
      arrow: 'toRight',
      due: 'delete',
    })
  })

  it('says the side a rename points at takes the new name', () => {
    expect(actionLanes({ kind: 'move', from: 'a.txt', to: 'b.txt', side: 'left', reason: reason('renamedOnSide', 'right') })).toEqual({
      right: 'renamed',
      arrow: 'toLeft',
      due: 'rename',
    })
  })

  it('says a file that changes folders is moved there', () => {
    expect(actionLanes({ kind: 'move', from: 'a/x.txt', to: 'b/x.txt', side: 'left', reason: reason('renamedOnSide', 'right') }).due).toBe('move')
    expect(actionLanes({ kind: 'relocate', from: 'left', to: 'right', reason: reason('mirror') }).due).toBe('move')
  })

  it('shows a conflict as changed on both sides with nothing decided yet', () => {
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

  it('says a file edited after the other side deleted it comes back there', () => {
    expect(actionLanes({ kind: 'copy', from: 'left', to: 'right', reason: reason('restoredOnSide', 'left') })).toEqual({
      left: 'changed',
      right: 'deleted',
      arrow: 'toRight',
      due: 'restore',
    })
  })

  it('marks folders like files', () => {
    expect(actionLanes({ kind: 'mkdir', to: 'left', reason: reason('dirNewOnSide', 'right') })).toEqual({
      right: 'new',
      arrow: 'toLeft',
      due: 'copy',
    })
    expect(actionLanes({ kind: 'rmdir', to: 'left', reason: reason('dirRemovedOnSide', 'right') })).toEqual({
      right: 'deleted',
      arrow: 'toLeft',
      due: 'delete',
    })
  })

  it('still says what the run does where the reason names no change, as a mirror does', () => {
    expect(actionLanes({ kind: 'delete', to: 'right', reason: reason('mirror', 'right') })).toEqual({ arrow: 'toRight', due: 'delete' })
  })
})

describe('dueSide', () => {
  it('is the side the arrow points at', () => {
    expect(dueSide({ arrow: 'toLeft', due: 'copy' })).toBe('left')
    expect(dueSide({ arrow: 'toRight', due: 'delete' })).toBe('right')
  })

  it('is none for an open conflict', () => {
    expect(dueSide({ arrow: 'conflict', left: 'changed', right: 'changed' })).toBeUndefined()
  })
})

describe('laneLine', () => {
  const side = (s: string) => (s === 'left' ? 'Phone' : 'NAS')
  const word = (key: string) => key.replace(/^lane\.(due\.)?/, '')

  it('keeps the first side on the left and says beside each side what happened and what the run does there', () => {
    expect(laneLine({ right: 'new', arrow: 'toLeft', due: 'copy' }, side, word)).toBe('Phone (copy) ← NAS (new)')
  })

  it('puts both words beside a side that changed and is about to change again', () => {
    expect(laneLine({ left: 'deleted', right: 'changed', arrow: 'toLeft', due: 'restore' }, side, word)).toBe(
      'Phone (deleted, restore) ← NAS (changed)',
    )
  })

  it('shows a conflict with a question mark between both changes', () => {
    expect(laneLine({ left: 'changed', right: 'changed', arrow: 'conflict' }, side, word)).toBe(
      'Phone (changed) ? NAS (changed)',
    )
  })
})
