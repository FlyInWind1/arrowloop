import { describe, expect, it } from 'vitest'

import { formatRate, parseRate, stepRate } from './rate'

describe('a speed limit', () => {
  it('reads kilobytes and megabytes in either case', () => {
    expect(parseRate('500k')).toEqual({ value: 500, unit: 'K' })
    expect(parseRate('500K')).toEqual({ value: 500, unit: 'K' })
    expect(parseRate('8M')).toEqual({ value: 8, unit: 'M' })
    expect(parseRate('1.5m')).toEqual({ value: 1.5, unit: 'M' })
  })

  it('reads a bare number as kilobytes, as rclone does', () => {
    expect(parseRate('300')).toEqual({ value: 300, unit: 'K' })
  })

  it('reads no limit from an empty field, a zero or off', () => {
    for (const none of ['', ' ', '0', 'off', 'OFF', '0M']) expect(parseRate(none)).toEqual({ value: 0, unit: 'K' })
  })

  it('keeps a timetable or split limit as written', () => {
    expect(parseRate('08:00,8M 23:00,off')).toEqual({ timetable: '08:00,8M 23:00,off' })
    expect(parseRate('10M:1M')).toEqual({ timetable: '10M:1M' })
    expect(parseRate('fast')).toEqual({ timetable: 'fast' })
  })

  it('writes what rclone reads', () => {
    expect(formatRate(500, 'K')).toBe('500K')
    expect(formatRate(8, 'M')).toBe('8M')
    expect(formatRate(0, 'M')).toBe('')
  })

  it('round trips through the field', () => {
    for (const rate of ['50K', '950K', '1M', '12M']) {
      const read = parseRate(rate)
      if (!('value' in read)) throw new Error(`${rate} read as a timetable`)
      expect(formatRate(read.value, read.unit)).toBe(rate)
    }
  })
})

describe('stepping a speed limit', () => {
  const up = (value: number, unit: 'K' | 'M') => stepRate({ value, unit }, 1)
  const down = (value: number, unit: 'K' | 'M') => stepRate({ value, unit }, -1)

  it('goes in 50 kilobytes below a megabyte', () => {
    expect(up(500, 'K')).toEqual({ value: 550, unit: 'K' })
    expect(down(500, 'K')).toEqual({ value: 450, unit: 'K' })
  })

  it('lands on the next step from a value between two', () => {
    expect(up(520, 'K')).toEqual({ value: 550, unit: 'K' })
    expect(down(520, 'K')).toEqual({ value: 500, unit: 'K' })
  })

  it('switches to megabytes at a thousand kilobytes and back below it', () => {
    expect(up(950, 'K')).toEqual({ value: 1, unit: 'M' })
    expect(down(1, 'M')).toEqual({ value: 950, unit: 'K' })
    expect(up(1000, 'K')).toEqual({ value: 2, unit: 'M' })
  })

  it('goes in whole megabytes above one', () => {
    expect(up(1, 'M')).toEqual({ value: 2, unit: 'M' })
    expect(up(1.5, 'M')).toEqual({ value: 2, unit: 'M' })
    expect(down(2.5, 'M')).toEqual({ value: 2, unit: 'M' })
    expect(down(8, 'M')).toEqual({ value: 7, unit: 'M' })
    expect(up(2048, 'K')).toEqual({ value: 3, unit: 'M' })
  })

  it('starts from no limit at the smallest step and stops there going down', () => {
    expect(up(0, 'K')).toEqual({ value: 50, unit: 'K' })
    expect(down(50, 'K')).toEqual({ value: 50, unit: 'K' })
    expect(down(0, 'K')).toEqual({ value: 0, unit: 'K' })
  })
})
