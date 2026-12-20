import { describe, expect, it } from 'vitest'

import { leftOut, passedBy, toConfirm } from './confirmDeletes'

const version = { path: 'x', size: 1, mod: '' }
const plan = {
  confirmDeletes: true,
  actions: [
    { path: 'new.txt', kind: 'copy', left: version },
    { path: 'gone.txt', kind: 'delete', right: version },
    { path: 'record.txt', kind: 'delete' },
  ],
  dirs: [
    { path: 'made', kind: 'mkdir' },
    { path: 'emptied', kind: 'rmdir' },
  ],
}

describe('the rows that wait to be ticked', () => {
  it('are the deleted files and folders, on a job that asks first', () => {
    expect([...toConfirm(plan)]).toEqual(['gone.txt', 'emptied'])
    expect(toConfirm({ ...plan, confirmDeletes: false }).size).toBe(0)
    expect(toConfirm({ actions: plan.actions }).size).toBe(0)
  })

  it('join the run when they are turned around and wait again when they are turned back', () => {
    const waiting = new Set(['gone.txt', 'other.txt'])
    const off = new Set(['gone.txt', 'other.txt', 'new.txt'])
    const joined = leftOut(waiting, new Set(), new Set(['gone.txt']), off)
    expect([...joined]).toEqual(['other.txt', 'new.txt'])
    expect([...leftOut(waiting, new Set(['gone.txt']), new Set(), joined)].sort()).toEqual(['gone.txt', 'new.txt', 'other.txt'])
  })

  it('are still offered to the side that wins for all', () => {
    expect([...passedBy(new Set(['gone.txt']), new Set(['gone.txt', 'new.txt']))]).toEqual(['new.txt'])
  })
})
