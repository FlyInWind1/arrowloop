import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { DEFAULT_MOTION, MOTION_VALUES } from './motion'

/**
 * Every motion level answers every dial. A level that leaves one out inherits
 * the bare :root value, which is the calm default, and the block still reads as
 * complete because each line in it is right.
 */

const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
const tokens = readFileSync(new URL('../tokens.css', import.meta.url), 'utf8')

/** The --motion-* names one single-line block declares. */
function dials(selector: string): string[] {
  const line = css.split('\n').find((l) => l.startsWith(`${selector} {`))
  expect(line, `${selector} has no block in index.css`).toBeDefined()
  return [...(line ?? '').matchAll(/(--motion-[\w-]+):/g)].map((m) => m[1] ?? '')
}

describe('the app motion dials', () => {
  const calm = dials(':root')

  it('reads the default block at all', () => {
    expect(calm).toContain('--motion-logo-dur')
  })

  it.each(MOTION_VALUES.filter((v) => v !== DEFAULT_MOTION))('are all answered at %s', (level) => {
    expect(dials(`:root[data-motion='${level}']`).sort()).toEqual([...calm].sort())
  })
})

const DIAL = /(--(?:motion|drag)-[a-z-]+)\s*:/g

/** The dials declared in every innermost rule whose selector is exactly `selector`. */
function declared(sheet: string, selector: string): Set<string> {
  const names = new Set<string>()
  for (const rule of sheet.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (rule[1]?.trim() !== selector) continue
    for (const dial of (rule[2] ?? '').matchAll(DIAL)) names.add(dial[1] ?? '')
  }
  return names
}

describe("GlimStone's motion dials", () => {
  const others = MOTION_VALUES.filter((v) => v !== DEFAULT_MOTION)
  const byLevel = Object.fromEntries(others.map((l) => [l, declared(tokens, `:root[data-motion='${l}']`)]))
  // A dial is whatever some level sets; the calm default is the bare :root.
  const all = new Set(others.flatMap((l) => [...(byLevel[l] ?? [])]))

  it('finds the dials at all', () => {
    expect(all.size).toBeGreaterThanOrEqual(15)
  })

  it('are all declared by the calm default', () => {
    const root = declared(tokens, ':root')
    expect([...all].filter((d) => !root.has(d))).toEqual([])
  })

  it('are never keyed to the default level by name', () => {
    for (const sheet of [tokens, css]) {
      expect(sheet).not.toMatch(/data-motion=['"]subtle['"]/)
    }
  })
})

describe('the page entrance', () => {
  // A transform kept after the entrance makes the page the containing block
  // of a fixed window inside it, such as the crypto window under Info, which
  // then lines up with the page and loses its top.
  it('keeps no transform once the page has come in', () => {
    const entrances = [...(tokens + css).matchAll(/glim-page-in var\([^,;]*/g)].map((m) => m[0])
    expect(entrances.length).toBeGreaterThan(0)
    for (const entrance of entrances) expect(entrance).toMatch(/ backwards$/)
  })
})

/** The text of every `@media (prefers-reduced-motion: no-preference)` block in the sheet. */
function gated(sheet: string): string {
  const head = '@media (prefers-reduced-motion: no-preference)'
  const blocks: string[] = []
  for (let at = sheet.indexOf(head); at >= 0; at = sheet.indexOf(head, at + 1)) {
    const open = sheet.indexOf('{', at)
    let depth = 0
    for (let i = open; i < sheet.length; i++) {
      if (sheet[i] === '{') depth++
      else if (sheet[i] === '}' && --depth === 0) {
        blocks.push(sheet.slice(open, i + 1))
        break
      }
    }
  }
  return blocks.join('\n')
}

describe("the app's own animations", () => {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const inside = gated(plain)

  it.each(['al-turn', 'al-flow-wave', 'al-flow-glide', 'al-flow-nudge', 'al-way-run', 'al-way-land', 'al-step-pop', 'al-step-ring', 'al-wait-breathe'])(
    'play %s only where the system allows motion',
    (name) => {
      const uses = [...plain.matchAll(new RegExp(`animation:[^;]*\\b${name}\\b[^;]*`, 'g'))].length
      expect(uses).toBeGreaterThan(0)
      expect([...inside.matchAll(new RegExp(`animation:[^;]*\\b${name}\\b[^;]*`, 'g'))]).toHaveLength(uses)
    },
  )

  it('name the quiet levels and never a lively one outside their dial blocks', () => {
    const rules = plain.split('\n').filter((l) => !/^:root\[data-motion='\w+'\] \{ --motion-/.test(l))
    expect(rules.join('\n')).not.toMatch(/data-motion=['"](?:wild|storm)['"]/)
  })
})
