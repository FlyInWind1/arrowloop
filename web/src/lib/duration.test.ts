import { describe, expect, it } from 'vitest'

import { readDuration, TOLERANCE_UNITS, writeDuration } from './duration'

describe('reading a stored duration', () => {
  it.each([
    ['30s', 30, 's'],
    ['60s', 60, 's'],
    ['  10m  ', 10, 'm'],
    ['1h', 1, 'h'],
    ['0h', 0, 'h'],
  ])('keeps %s in its unit', (text, amount, unit) => {
    expect(readDuration(text)).toEqual({ amount, unit })
  })

  it('reads a bare number as seconds', () => {
    expect(readDuration('5')).toEqual({ amount: 5, unit: 's' })
  })

  it('keeps the total of any other spelling in the largest unit that loses nothing', () => {
    expect(readDuration('1m30s')).toEqual({ amount: 90, unit: 's' })
    expect(readDuration('2h30m')).toEqual({ amount: 150, unit: 'm' })
    expect(readDuration('1h0m0s')).toEqual({ amount: 1, unit: 'h' })
    expect(readDuration('1.5h')).toEqual({ amount: 90, unit: 'm' })
  })

  it('reads nothing, and what is no duration in the units on offer, as none', () => {
    for (const text of ['', 'later', '500ms', '-5s']) expect(readDuration(text), text).toEqual({ amount: 0, unit: 's' })
  })

  it('reads a fraction of a second where milliseconds are on offer', () => {
    expect(readDuration('500ms', TOLERANCE_UNITS)).toEqual({ amount: 500, unit: 'ms' })
    expect(readDuration('1.5s', TOLERANCE_UNITS)).toEqual({ amount: 1500, unit: 'ms' })
    expect(readDuration('2s', TOLERANCE_UNITS)).toEqual({ amount: 2, unit: 's' })
  })
})

describe('writing one back', () => {
  it('writes what the engine parses, and nothing for none', () => {
    expect(writeDuration(30, 's')).toBe('30s')
    expect(writeDuration(250, 'ms')).toBe('250ms')
    expect(writeDuration(0, 'h')).toBe('')
  })
})
