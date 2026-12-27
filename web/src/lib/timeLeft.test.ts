import { describe, expect, it } from 'vitest'

import { en } from './i18n.data'
import { nextRunLine, timeLeft } from './timeLeft'

const now = Date.parse('2026-12-12T10:00:00Z')
const after = (minutes: number) => new Date(now + minutes * 60_000).toISOString()

describe('the time left until a run', () => {
  it('counts whole minutes below an hour', () => {
    expect(timeLeft(after(36), 'en', now)).toEqual({ unit: 'minute', n: '36' })
    expect(timeLeft(after(0.2), 'en', now)).toEqual({ unit: 'minute', n: '1' })
  })

  it('counts hours to one decimal below a day', () => {
    expect(timeLeft(after(150), 'en', now)).toEqual({ unit: 'hour', n: '2.5' })
    expect(timeLeft(after(192), 'en', now)).toEqual({ unit: 'hour', n: '3.2' })
    expect(timeLeft(after(59.8), 'en', now)).toEqual({ unit: 'hour', n: '1' })
  })

  it('counts days to one decimal from a day on', () => {
    expect(timeLeft(after(2.7 * 1440), 'en', now)).toEqual({ unit: 'day', n: '2.7' })
    expect(timeLeft(after(1439.9), 'en', now)).toEqual({ unit: 'day', n: '1' })
  })

  it('writes the decimal the way the language does', () => {
    expect(timeLeft(after(150), 'de', now)).toEqual({ unit: 'hour', n: '2,5' })
  })

  it('says nothing about a run that is already due', () => {
    expect(timeLeft(after(0), 'en', now)).toBeUndefined()
    expect(timeLeft(after(-5), 'en', now)).toBeUndefined()
    expect(timeLeft('not a time', 'en', now)).toBeUndefined()
  })
})

describe("a job card's line on its next run", () => {
  const t = (key: keyof typeof en, vars: Record<string, string | number> = {}) =>
    en[key].replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name]))
  const when = () => 'Today, 12:30'

  it('gives the time of the run and how long until it, which stays on one line', () => {
    expect(nextRunLine({ nextRun: after(150), disabled: false }, when, t, 'en', now)).toBe('next run Today, 12:30 (in\u00a02.5\u00a0h)')
  })

  it('leaves the time left out once the run is due', () => {
    expect(nextRunLine({ nextRun: after(-1), disabled: false }, when, t, 'en', now)).toBe('next run Today, 12:30')
  })

  it('says nothing for a job that is off or has no next run', () => {
    expect(nextRunLine({ nextRun: after(150), disabled: true }, when, t, 'en', now)).toBe('')
    expect(nextRunLine({ disabled: false }, when, t, 'en', now)).toBe('')
  })
})
