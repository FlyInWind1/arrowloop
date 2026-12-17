import { describe, expect, it } from 'vitest'

import { formatRate, parseRate } from './rate'

describe('a speed limit', () => {
  it('reads kilobytes and megabytes in either case, a megabyte being 1024 kilobytes', () => {
    expect(parseRate('500k')).toEqual({ kb: 500 })
    expect(parseRate('500K')).toEqual({ kb: 500 })
    expect(parseRate('8M')).toEqual({ kb: 8192 })
    expect(parseRate('1.5m')).toEqual({ kb: 1536 })
  })

  it('reads a bare number as kilobytes, as rclone does', () => {
    expect(parseRate('300')).toEqual({ kb: 300 })
  })

  it('reads no limit from an empty field, a zero or off', () => {
    for (const none of ['', ' ', '0', 'off', 'OFF', '0M']) expect(parseRate(none)).toEqual({ kb: 0 })
  })

  it('keeps a timetable or split limit as written', () => {
    expect(parseRate('08:00,8M 23:00,off')).toEqual({ timetable: '08:00,8M 23:00,off' })
    expect(parseRate('10M:1M')).toEqual({ timetable: '10M:1M' })
    expect(parseRate('fast')).toEqual({ timetable: 'fast' })
  })

  it('writes megabytes where they come out whole and kilobytes otherwise', () => {
    expect(formatRate(8192)).toBe('8M')
    expect(formatRate(1024)).toBe('1M')
    expect(formatRate(500)).toBe('500k')
    expect(formatRate(1536)).toBe('1536k')
  })

  it('writes no limit as the empty field the engine takes for none', () => {
    expect(formatRate(0)).toBe('')
  })

  it('round trips through the field', () => {
    for (const rate of ['50k', '950k', '1M', '12M']) {
      const read = parseRate(rate)
      if (!('kb' in read)) throw new Error(`${rate} read as a timetable`)
      expect(formatRate(read.kb)).toBe(rate)
    }
  })
})
