import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

const src = join(dirname(fileURLToPath(import.meta.url)), '..')
const css = readFileSync(join(src, 'index.css'), 'utf8')

function rule(selector: string): string {
  const start = css.indexOf(`\n${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}

describe('the parts drawn differently from GlimStone', () => {
  it('fills the strip of an instance card with the accent and gives the logo its contrast', () => {
    expect(rule('.glim-instance-mark')).toMatch(/background: var\(--accent\);\s*color: var\(--accent-contrast\);/)
  })

  it('lays an instance as a group on the card around it, except in the flat layout', () => {
    const group = rule(':root:not([data-layout="flat"]) .glim-panel .glim-instance')
    expect(group).toContain('background-color: var(--stone-surface2)')
    expect(group).toContain('border-radius: var(--radius-nested)')
    expect(group).toContain('box-shadow: none')
    expect(css).toMatch(/:root:not\(\[data-layout="flat"\]\) \.glim-panel \.glim-instance \.glim-btn--subtle[^{]*\{\s*background-color: var\(--stone-surface3\);/)
  })

  it('keeps the two sides and the open part of the job window filled', () => {
    const parts = rule(':where(:root:not([data-layout="flat"]) .glim-modal-card) :is(.al-way-side, .al-part-panel)')
    expect(parts).toContain('background-color: var(--stone-surface2)')
    expect(parts).toContain('--pill-ground: var(--stone-surface3)')
    expect(parts).toContain('--field-rest:')
  })

  it('gives a short number without a unit the width of one with a unit', () => {
    const tokens = readFileSync(join(src, 'tokens.css'), 'utf8')
    const withUnit = [...tokens.matchAll(/\.glim-field-row--short > \.glim-num-wrap:has\(> \.glim-num-unit\) > \.glim-num-field \{ (width: [\d.]+rem;) \}/g)].map((m) => m[1])
    const any = [...css.matchAll(/\.glim-field-row--short > \.glim-num-wrap > \.glim-num-field \{\s*(width: [\d.]+rem;)/g)].map((m) => m[1])
    expect(withUnit).toHaveLength(2)
    expect(any).toEqual(withUnit)
  })

  it('leaves the arrows out of a number field whose unit is a dropdown', () => {
    expect(rule('.glim-unit-field > .glim-num-steppers')).toContain('display: none')
    expect(rule('.glim-unit-field')).toContain('--unit-field-arrows: 0px')
  })
})
