// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { DirectionGlyph } from './Direction'

afterEach(cleanup)

function flow(direction: 'leftToRight' | 'rightToLeft' | 'both') {
  const { container } = render(<DirectionGlyph direction={direction} flowing />)
  return container.querySelector('svg')!
}

/** Which way each lane points. */
function lanes(svg: SVGSVGElement): string[] {
  return [...svg.querySelectorAll('[data-lane]')].map((lane) => lane.getAttribute('data-lane')!)
}

describe("a running job's direction", () => {
  it('points its arrow at the side the files go to', () => {
    const svg = flow('leftToRight')
    expect(svg.classList).toContain('glim-art')
    expect(svg.querySelectorAll('.al-flow')).toHaveLength(1)
    expect(lanes(svg)).toEqual(['right'])
  })

  it('turns the arrow round for a job that copies to the left', () => {
    const svg = flow('rightToLeft')
    expect(lanes(svg)).toEqual(['left'])
    expect(svg.querySelector('[data-lane="left"]')!.getAttribute('transform')).toContain('scale(-1 1)')
  })

  it('glides an arrow each way, the right above the left, for a job that copies both ways', () => {
    const svg = flow('both')
    expect(lanes(svg)).toEqual(['right', 'left'])
    for (const lane of svg.querySelectorAll('[data-lane]')) expect(lane.querySelectorAll('.al-flow')).toHaveLength(1)
  })

  it('draws the arrows alone, with no track or line under them', () => {
    const svg = flow('both')
    expect(svg.querySelectorAll('rect, line, [stroke], [class*="stroke"], [class*="stone"]')).toHaveLength(0)
  })

  it('keeps the plain arrow while the job rests', () => {
    const { container } = render(<DirectionGlyph direction="both" />)
    expect(container.querySelector('.al-flow')).toBeNull()
  })

  it('reads the direction without any motion, from the arrows alone', () => {
    for (const shape of flow('both').querySelectorAll('path, rect')) expect(shape.getAttribute('fill')).toBeNull()
  })
})
