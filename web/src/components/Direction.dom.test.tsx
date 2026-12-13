// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { DirectionGlyph } from './Direction'

afterEach(cleanup)

function flow(direction: 'leftToRight' | 'rightToLeft' | 'both') {
  const { container } = render(<DirectionGlyph direction={direction} flowing />)
  return container.querySelector('svg')!
}

/** Which side of the track each lane's tip stands on. */
function tips(svg: SVGSVGElement): string[] {
  return [...svg.querySelectorAll('[data-tip]')].map((tip) => tip.getAttribute('data-tip')!)
}

describe("a running job's direction", () => {
  it('sends small parcels along a track toward the side the files go to', () => {
    const svg = flow('leftToRight')
    expect(svg.classList).toContain('glim-art')
    expect(svg.querySelectorAll('.al-parcel').length).toBeGreaterThanOrEqual(2)
    expect(tips(svg)).toEqual(['right'])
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
