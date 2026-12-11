import { describe, expect, it } from 'vitest'

import { actionWay, kindKey } from './actionWay'

const side = (s: string) => (s === 'left' ? 'Phone' : 'NAS')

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

describe('the line that says where a planned change happens', () => {
  it('names both sides of a copy', () => {
    expect(actionWay({ kind: 'copy', from: 'left', to: 'right' }, side)).toBe('Phone → NAS')
  })

  it('names both sides of a file a move job sends over', () => {
    expect(actionWay({ kind: 'relocate', from: 'right', to: 'left' }, side)).toBe('NAS → Phone')
  })

  it('names the side and both names of a rename', () => {
    expect(actionWay({ kind: 'move', from: 'notes/a.md', to: 'notes/b.md', side: 'right' }, side)).toBe('NAS: a.md → b.md')
  })

  it('names the side and both paths of a move', () => {
    expect(actionWay({ kind: 'move', from: 'notes/a.md', to: 'old/a.md', side: 'left' }, side)).toBe('Phone: notes/a.md → old/a.md')
  })

  it('leaves the side out of a move from an engine that does not name it', () => {
    expect(actionWay({ kind: 'move', from: 'notes/a.md', to: 'old/a.md' }, side)).toBe('notes/a.md → old/a.md')
  })

  it('names the side a deletion happens on', () => {
    expect(actionWay({ kind: 'delete', to: 'right' }, side)).toBe('NAS')
  })
})
