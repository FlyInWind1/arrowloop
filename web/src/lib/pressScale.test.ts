import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** The selector of the rule that presses every button to .97. */
const press = /([^{}]+)\{\s*scale: 0\.97;\s*\}/.exec(css)?.[1] ?? ''

describe('the press every button gives way to', () => {
  it('is found at all', () => {
    expect(press).toMatch(/:active/)
  })

  it("leaves a fold's head row its size, so the arrow at its far end stays under the pointer until the click lands", () => {
    const left = /:not\(([\s\S]*?)\):active/.exec(press)?.[1] ?? ''
    expect(left).toMatch(/\.glim-disclosure-trigger/)
  })
})
