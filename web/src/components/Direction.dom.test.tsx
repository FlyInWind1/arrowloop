// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { DirectionGlyph, FlowArrows, type FlowKind } from './Direction'

afterEach(cleanup)

function flow(direction: 'leftToRight' | 'rightToLeft' | 'both', kind?: FlowKind) {
  const { container } = render(kind ? <FlowArrows direction={direction} kind={kind} /> : <DirectionGlyph direction={direction} flowing />)
  return container.querySelector('svg')!
}

/** Which way each lane points. */
function lanes(svg: SVGSVGElement): string[] {
  return [...svg.querySelectorAll('[data-lane]')].map((lane) => lane.getAttribute('data-lane')!)
}

const KINDS: FlowKind[] = ['wave', 'glide', 'nudge']

describe("a running job's direction", () => {
  it('points its arrows at the side the files go to', () => {
    const svg = flow('leftToRight')
    expect(svg.classList).toContain('glim-art')
    expect(svg.querySelectorAll('.al-flow').length).toBeGreaterThanOrEqual(1)
    expect(lanes(svg)).toEqual(['right'])
  })

  it.each(KINDS)('turns the %s arrows round for a job that copies to the left', (kind) => {
    const svg = flow('rightToLeft', kind)
    expect(lanes(svg)).toEqual(['left'])
    expect(svg.querySelector('[data-lane="left"]')!.getAttribute('transform')).toContain('scale(-1 1)')
  })

  it.each(KINDS)('runs a %s lane each way, the right above the left, for a job that copies both ways', (kind) => {
    const svg = flow('both', kind)
    expect(lanes(svg)).toEqual(['right', 'left'])
    for (const lane of svg.querySelectorAll('[data-lane]')) expect(lane.querySelectorAll(`.al-flow-${kind}`).length).toBeGreaterThanOrEqual(1)
  })

  it.each(KINDS)('draws the %s arrows alone, with no track or line under them', (kind) => {
    const svg = flow('both', kind)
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
