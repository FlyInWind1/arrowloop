import { describe, expect, it } from 'vitest'
import { localDay } from './localDay.ts'

describe('localDay', () => {
  it('names the day on the reader\'s clock from its first to its last hour', () => {
    expect(localDay(new Date(2026, 0, 2, 0, 1))).toBe('2026-01-02')
    expect(localDay(new Date(2026, 0, 2, 23, 59))).toBe('2026-01-02')
  })
})
