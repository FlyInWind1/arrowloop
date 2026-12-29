import { describe, expect, it } from 'vitest'

import { damagedSaid } from './fileCheck'
import { en } from './i18n.data'

const t = (key: keyof typeof en, vars: Record<string, string | number> = {}) =>
  en[key].replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name]))
const places: [string, string] = ['Photos', 'Backup']

describe('damagedSaid', () => {
  it('names the place of the copy that went bad', () => {
    expect(damagedSaid({ code: 'contentChanged', path: 'a.jpg', side: 'right' }, t, places)).toBe('The copy in Backup is damaged')
    expect(damagedSaid({ code: 'unreadable', path: 'a.jpg', side: 'left' }, t, places)).toBe('The copy in Photos cannot be read')
  })

  it('leaves open which copy is good where the engine cannot tell', () => {
    expect(damagedSaid({ code: 'agreedButDiffer', path: 'a.jpg' }, t, places)).toContain('cannot tell which one is good')
  })
})
