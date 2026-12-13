// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { DirectionGlyph } from './Direction'

afterEach(cleanup)

function flow(direction: 'leftToRight' | 'rightToLeft' | 'both') {
  const { container } = render(<DirectionGlyph direction={direction} flowing />)
  return container.querySelector('svg')!
}

/** Which side each lane's tip stands on. */
function tips(svg: SVGSVGElement): string[] {
  return [...svg.querySelectorAll('[data-tip]')].map((tip) => tip.getAttribute('data-tip')!)
}

describe("a running job's direction", () => {
  it('sends small parcels toward the side the files go to', () => {
    const svg = flow('leftToRight')
    expect(svg.classList).toContain('glim-art')
    expect(svg.querySelectorAll('.al-parcel').length).toBeGreaterThanOrEqual(2)
    expect(tips(svg)).toEqual(['right'])
  })

  it('draws no track under the parcels, only a glint at each tip for them to land in', () => {
    const svg = flow('both')
    expect(svg.querySelector('.glim-art-fill-stone-shade, .glim-art-fill-stone')).toBeNull()
    for (const lane of svg.querySelectorAll('[data-lane]')) {
      expect(lane.querySelectorAll('.al-flow-tip')).toHaveLength(1)
      expect(lane.querySelectorAll('.al-flow-glint')).toHaveLength(1)
    }
  })

  it('sends the parcels of a left lane the mirrored way', () => {
    const svg = flow('both')
    const way = (lane: string) => (svg.querySelector(`[data-lane="${lane}"]`) as SVGGElement).style.getPropertyValue('--way')
    expect([way('right'), way('left')]).toEqual(['1', '-1'])
  })

  it('sends them the other way for a job that copies to the left', () => {
    expect(tips(flow('rightToLeft'))).toEqual(['left'])
  })

  it('runs two lanes, one each way, for a job that copies both ways', () => {
    const svg = flow('both')
    expect(tips(svg).sort()).toEqual(['left', 'right'])
    expect(new Set([...svg.querySelectorAll('.al-parcel')].map((p) => p.closest('[data-lane]')?.getAttribute('data-lane'))).size).toBe(2)
  })

  it('keeps the plain arrow while the job rests', () => {
    const { container } = render(<DirectionGlyph direction="both" />)
    expect(container.querySelector('.al-parcel')).toBeNull()
  })

  it('reads the direction without any motion, from the tips alone', () => {
    for (const shape of flow('both').querySelectorAll('path, rect')) expect(shape.getAttribute('fill')).toBeNull()
  })
})
