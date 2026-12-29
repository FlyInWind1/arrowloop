import { describe, expect, it } from 'vitest'

import { edgeAt, trayWords } from './desk'
import { failureSentences } from './failure'
import { de, type Translate } from './i18n.data'

describe('the edge a press resizes from', () => {
  it.each([
    ['the middle', 180, 240, ''],
    ['the top', 180, 2, 'n'],
    ['the bottom', 180, 477, 's'],
    ['the left', 1, 240, 'w'],
    ['the right', 357, 240, 'e'],
    ['the top left corner', 2, 3, 'nw'],
    ['the bottom right corner', 358, 478, 'se'],
    ['just inside the border', 6, 6, ''],
  ])('%s', (_, x, y, want) => {
    expect(edgeAt(x, y, 360, 480)).toBe(want)
  })
})

const t: Translate = (key, vars) =>
  Object.entries(vars ?? {}).reduce((said, [name, value]) => said.replaceAll(`{${name}}`, String(value)), de[key])

describe('the tray words', () => {
  it('carry why a failing job failed, in the words the history uses', () => {
    const words = trayWords(t)
    expect(words.failures).toEqual(failureSentences(t))
    expect(words.engineSaid).toBe(de['failure.engineSaid'])
  })

  it('name every kind of finding a notification can be about', () => {
    const words = trayWords(t)
    expect(words.kindUnusual).toBe(de['anomaly.kind.unusual'])
    expect(words.kindDiffers).toBe(de['anomaly.kind.differs'])
    expect(words.kindWaiting).toBe(de['anomaly.kind.waiting'])
    expect(words.kindDamaged).toBe(de['anomaly.kind.damaged'])
  })
})
