// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { Empty } from './Shell'

afterEach(cleanup)

describe('an empty list', () => {
  it("stands as GlimStone's empty state, a picture of what is missing over the words", () => {
    const { container } = render(<Empty art="trash">The trash is empty.</Empty>)
    const empty = container.querySelector('[data-glim="EmptyState"]') as HTMLElement
    expect(empty.classList.contains('glim-empty')).toBe(true)
    expect(empty.classList.contains('glim-card')).toBe(false)
    expect(empty.querySelector('.glim-empty-glyph .glim-empty-art svg.glim-art')).toBeTruthy()
    expect(empty.querySelector('.glim-empty-title')?.textContent).toBe('The trash is empty.')
  })

  it('holds the picture and the title and nothing else, so every empty card looks alike', () => {
    const { container } = render(<Empty art="trash">The trash is empty.</Empty>)
    const empty = container.querySelector('[data-glim="EmptyState"]') as HTMLElement
    expect([...empty.children].map((c) => c.className)).toEqual(['glim-empty-glyph', 'glim-empty-title'])
  })

  it('shows a wait without a picture, since nothing is known to be missing yet', () => {
    const { container } = render(<Empty>Working…</Empty>)
    expect(container.querySelector('.glim-empty-glyph')).toBeNull()
    expect(container.querySelector('.glim-empty-title')?.textContent).toBe('Working…')
  })
})
