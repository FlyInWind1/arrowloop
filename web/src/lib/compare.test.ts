import { describe, expect, it } from 'vitest'

import { compareView, diffRows, lineDiff, type ComparedSide, type DiffLine } from './compare'

const side = (over: Partial<ComparedSide>): ComparedSide => ({ path: 'a.txt', size: 1, mod: '2026-12-20T10:00:00Z', kind: 'other', ...over })

/** Puts each version back together from the diff, which a correct diff always allows. */
function rebuilt(lines: DiffLine[]): [string[], string[]] {
  return [lines.filter((l) => l.kind !== 'right').map((l) => l.text), lines.filter((l) => l.kind !== 'left').map((l) => l.text)]
}

describe('which view a comparison gets', () => {
  it('diffs two texts', () => {
    expect(compareView({ left: side({ kind: 'text', text: 'a' }), right: side({ kind: 'text', text: '' }) })).toBe('text')
  })

  it('sets two pictures next to each other', () => {
    const pic = side({ kind: 'picture', picture: 'data:image/png;base64,AA' })
    expect(compareView({ left: pic, right: pic })).toBe('picture')
  })

  it('shows only the details for anything else', () => {
    expect(compareView({ left: side({}), right: side({}) })).toBe('details')
    expect(compareView({ left: side({ kind: 'text', text: 'a' }), right: side({ kind: 'picture', picture: 'data:,' }) })).toBe('details')
  })

  it('says a version above the limit is too large, whatever the other holds', () => {
    expect(compareView({ left: side({ kind: 'text', text: 'a' }), right: side({ kind: 'text', tooLarge: true, limit: 10 }) })).toBe('tooLarge')
    expect(compareView({ left: side({ kind: 'picture', tooLarge: true, limit: 10 }), right: side({}) })).toBe('tooLarge')
  })
})

describe('the line diff', () => {
  it('finds nothing between two equal texts', () => {
    const lines = lineDiff('a\nb\n', 'a\nb\n')
    expect(lines.map((l) => l.kind)).toEqual(['same', 'same'])
    expect(lines[1]).toEqual({ kind: 'same', left: 2, right: 2, text: 'b' })
  })

  it('marks a line only one side holds, numbered on that side', () => {
    expect(lineDiff('milk\neggs', 'milk\nbread\neggs')).toEqual([
      { kind: 'same', left: 1, right: 1, text: 'milk' },
      { kind: 'right', right: 2, text: 'bread' },
      { kind: 'same', left: 2, right: 3, text: 'eggs' },
    ])
  })

  it('shows a changed line as the left one followed by the right one', () => {
    expect(lineDiff('start 15\nend', 'start 16\nend').map((l) => [l.kind, l.text])).toEqual([
      ['left', 'start 15'],
      ['right', 'start 16'],
      ['same', 'end'],
    ])
  })

  it('reads Windows line ends as line ends', () => {
    expect(lineDiff('a\r\nb\r\n', 'a\nb\n').every((l) => l.kind === 'same')).toBe(true)
  })

  it('compares an empty version as one without lines', () => {
    expect(lineDiff('', 'one\ntwo')).toEqual([
      { kind: 'right', right: 1, text: 'one' },
      { kind: 'right', right: 2, text: 'two' },
    ])
  })

  it('keeps both versions whole, also where they differ a lot', () => {
    const a = Array.from({ length: 300 }, (_, i) => `line ${i % 7} ${i % 3}`).join('\n')
    const b = Array.from({ length: 280 }, (_, i) => `line ${i % 5} ${i % 3}`).join('\n')
    expect(rebuilt(lineDiff(a, b))).toEqual([a.split('\n'), b.split('\n')])
  })

  it('still answers for two texts that share hardly a line', () => {
    const a = Array.from({ length: 4000 }, (_, i) => `left ${i}`).join('\n')
    const b = Array.from({ length: 4000 }, (_, i) => `right ${i}`).join('\n')
    const lines = lineDiff(a, b)
    expect(rebuilt(lines)).toEqual([a.split('\n'), b.split('\n')])
    expect(lines.filter((l) => l.kind === 'same')).toHaveLength(0)
  })
})

describe('the rows of a diff', () => {
  const long = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `same ${from + i}`)
  const text = [...long(10), 'old', ...long(10, 10)].join('\n')
  const changed = [...long(10), 'new', ...long(10, 10)].join('\n')

  it('folds a long run of equal lines, keeping the lines next to a change', () => {
    const rows = diffRows(lineDiff(text, changed), new Set(), 3)
    expect(rows.map((r) => (r.kind === 'fold' ? `fold ${r.count}` : r.line.text))).toEqual([
      'fold 7',
      'same 7',
      'same 8',
      'same 9',
      'old',
      'new',
      'same 10',
      'same 11',
      'same 12',
      'fold 7',
    ])
  })

  it('shows a folded run once it is opened', () => {
    const closed = diffRows(lineDiff(text, changed), new Set(), 3)
    const first = closed[0]
    expect(first?.kind).toBe('fold')
    const opened = diffRows(lineDiff(text, changed), new Set([first?.kind === 'fold' ? first.id : '']), 3)
    expect(opened[0]).toMatchObject({ kind: 'fold', open: true, count: 7 })
    expect(opened.filter((r) => r.kind === 'line')).toHaveLength(10 + 2 + 3)
  })

  it('leaves a short run of equal lines as it is', () => {
    const rows = diffRows(lineDiff('a\nb\nc\nx\nd', 'a\nb\nc\ny\nd'), new Set(), 3)
    expect(rows.some((r) => r.kind === 'fold')).toBe(false)
  })

  it('folds nothing between two equal texts', () => {
    expect(diffRows(lineDiff(text, text), new Set(), 3).every((r) => r.kind === 'line')).toBe(true)
  })
})
