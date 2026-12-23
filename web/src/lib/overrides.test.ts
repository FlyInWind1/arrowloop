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

  it('leaves the arrows out of a number field whose unit is a dropdown', () => {
    expect(rule('.glim-unit-field > .glim-num-steppers')).toContain('display: none')
    expect(rule('.glim-unit-field')).toContain('--unit-field-arrows: 0px')
  })
})
