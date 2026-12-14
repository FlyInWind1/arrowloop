import { describe, expect, it } from 'vitest'

import { kindKey, moveWay } from './actionWay'

describe('the heading a planned change goes under', () => {
  it('calls a move that keeps the folder a rename', () => {
    expect(kindKey({ kind: 'move', from: 'notes/a.md', to: 'notes/b.md' })).toBe('kind.rename')
  })

  it('calls a move into another folder a move', () => {
    expect(kindKey({ kind: 'move', from: 'notes/a.md', to: 'old/a.md' })).toBe('kind.move')
  })

  it('calls a rename at the top of the job a rename', () => {
    expect(kindKey({ kind: 'move', from: 'a.md', to: 'b.md' })).toBe('kind.rename')
  })

  it('lists a file a move job sends over as moved', () => {
    expect(kindKey({ kind: 'relocate', from: 'left', to: 'right' })).toBe('kind.move')
  })

  it('gives every other kind its own heading', () => {
    expect(kindKey({ kind: 'copy' })).toBe('kind.copy')
    expect(kindKey({ kind: 'delete' })).toBe('kind.delete')
    expect(kindKey({ kind: 'trash' })).toBe('kind.delete')
    expect(kindKey({ kind: 'mkdir' })).toBe('kind.mkdir')
    expect(kindKey({ kind: 'rmdir' })).toBe('kind.rmdir')
    expect(kindKey({ kind: 'conflict' })).toBe('kind.conflict')
  })
})

describe('the names a move goes between', () => {
  it('gives only the two names of a rename', () => {
    expect(moveWay({ kind: 'move', from: 'notes/a.md', to: 'notes/b.md', side: 'right' })).toBe('a.md → b.md')
  })

  it('gives both paths of a move into another folder', () => {
    expect(moveWay({ kind: 'move', from: 'notes/a.md', to: 'old/a.md', side: 'left' })).toBe('notes/a.md → old/a.md')
  })

  it('says nothing for a change that keeps its name', () => {
    expect(moveWay({ kind: 'copy', from: 'left', to: 'right' })).toBe('')
  })
})
