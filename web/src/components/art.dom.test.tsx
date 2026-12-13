// @vitest-environment jsdom
// Every explainer picture is a GlimStone picture in layers: it comes together
// from its depths while it tilts flat, then plays one small payoff. These
// tests read the markup the motion engine animates, so a part that would
// fight the engine is caught here rather than on screen.
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { Kit, Lit, TOP_LAYER } from './art'
import { EMPTY_KINDS, EmptyPicture } from './emptyArt'
import { LearningRings } from './LearningRings'
import { LOGO_GOLD } from './LogoMark'
import { StepPicture as PairingStep } from '../pages/settings/pairing/pairingArt'
import { StepPicture as WelcomeStep } from '../pages/welcomeArt'

afterEach(cleanup)

const PAYOFF = ['glim-art-pop', 'glim-art-turn', 'glim-art-draw', 'glim-art-burst']

const PICTURES: [string, ReactNode][] = [
  ['the welcome step that adds a target', <WelcomeStep step={1} />],
  ['the welcome step that sets up a job', <WelcomeStep step={2} />],
  ['the welcome step that syncs', <WelcomeStep step={3} />],
  ['the pairing step that makes a phrase', <PairingStep step={1} />],
  ['the pairing step that enters it', <PairingStep step={2} />],
  ['the pairing step that approves', <PairingStep step={3} />],
  ...EMPTY_KINDS.map((kind): [string, ReactNode] => [`the empty ${kind} card`, <EmptyPicture kind={kind} />]),
]

function scene(picture: ReactNode): SVGSVGElement {
  const { container } = render(<>{picture}</>)
  const found = container.querySelectorAll<SVGSVGElement>('svg.glim-art.glim-art-scene')
  expect(found).toHaveLength(1)
  return found[0]!
}

function layerOf(el: Element): number {
  const hit = [...el.classList].find((c) => /^glim-art-l\d+$/.test(c))
  return hit ? Number(hit.slice('glim-art-l'.length)) : 0
}

describe('a picture in layers', () => {
  it.each(PICTURES)('%s comes together from its depths and ends on a payoff', (_, picture) => {
    const svg = scene(picture)
    const parts = [...svg.querySelectorAll('[data-part]')]
    expect(parts.length).toBeGreaterThanOrEqual(3)
    expect(new Set(parts.map(layerOf)).size).toBeGreaterThanOrEqual(3)
    for (const part of parts) {
      expect(part.parentElement?.closest('[data-part]')).toBeNull()
      expect([...part.classList].filter((c) => !/^glim-art-l\d+$/.test(c))).toEqual([])
      expect(layerOf(part)).toBeLessThanOrEqual(TOP_LAYER)
    }
    for (const layered of svg.querySelectorAll("[class*='glim-art-l']")) {
      expect(layered.hasAttribute('data-part')).toBe(true)
    }
    const payoffs = [...svg.querySelectorAll(PAYOFF.map((c) => `.${c}`).join(','))]
    expect(payoffs.length).toBeGreaterThan(0)
    for (const el of payoffs) {
      expect(el.closest('[data-part]')).not.toBeNull()
      expect(el.hasAttribute('transform')).toBe(false)
      expect([...el.classList].filter((c) => c !== 'glim-art-idle' && c !== 'glim-art-idle-x')).toHaveLength(1)
      // Firefox swings a pop or a turn about the wrong middle when it holds an svg of its own.
      if (!el.classList.contains('glim-art-draw')) expect(el.querySelector('svg')).toBeNull()
    }
  })

  it.each(PICTURES)('%s takes its colours from the theme', (_, picture) => {
    const svg = scene(picture)
    for (const shape of svg.querySelectorAll('[data-part] :is(path, rect, circle, polygon)')) {
      if (shape.closest('svg') !== svg) continue
      expect(shape.getAttribute('fill') ?? 'none', shape.outerHTML.slice(0, 80)).toMatch(/^(none|currentColor)$/)
    }
  })

  it('draws a kit piece in the picture units, so a payoff around it keeps its middle', () => {
    const { container } = render(
      <svg viewBox="0 0 100 100">
        <g className="glim-art-pop">
          <Kit name="folder" x={50} y={50} width={40} />
        </g>
      </svg>,
    )
    const pop = container.querySelector('.glim-art-pop')!
    expect(pop.querySelector('svg')).toBeNull()
    expect(pop.querySelector("[data-kit='folder-front']")).not.toBeNull()
  })

  it('gives two kit pieces of one kind clips of their own', () => {
    const { container } = render(
      <svg viewBox="0 0 100 100">
        <Kit name="key" x={25} y={50} width={40} />
        <Kit name="key" x={75} y={50} width={40} />
      </svg>,
    )
    const ids = [...container.querySelectorAll('clipPath')].map((c) => c.id)
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
  })

  it('lights the upper left half of a body and shades the rest', () => {
    const { container } = render(
      <svg viewBox="0 0 100 100">
        <Lit tone="stone" shape={{ x: 10, y: 10, width: 40, height: 20, rx: 4 }} />
      </svg>,
    )
    const [shade, lit] = [...container.querySelectorAll('svg > *')]
    expect(shade?.getAttribute('class')).toBe('glim-art-fill-stone-shade')
    expect(lit?.getAttribute('class')).toBe('glim-art-fill-stone')
    expect(lit?.getAttribute('d')).toMatch(/^M/)
  })
})

describe('the sparks', () => {
  it.each(PICTURES)('%s circles each round spark with one turning group inside its pop', (_, picture) => {
    const svg = scene(picture)
    for (const mote of svg.querySelectorAll('[data-part="mote"]')) {
      const pop = mote.querySelector(':scope > .glim-art-pop')!
      expect([...pop.classList]).toEqual(['glim-art-pop'])
      const orbits = mote.querySelectorAll('.glim-art-orbit')
      expect(orbits).toHaveLength(1)
      expect(orbits[0]!.parentElement).toBe(pop)
      expect(orbits[0]!.querySelector('g, .glim-art-orbit-keep')).toBeNull()
      expect(orbits[0]!.querySelector('circle')).not.toBeNull()
    }
    expect(svg.querySelectorAll('.glim-art-orbit-keep')).toHaveLength(0)
  })
})

describe('the step pictures', () => {
  const steps = [1, 2, 3] as const

  it.each(steps)('draw welcome card %i as a picture, with no buttons or words of their own', (step) => {
    const svg = scene(<WelcomeStep step={step} />)
    expect(svg.querySelectorAll('text, foreignObject')).toHaveLength(0)
  })

  it.each(steps)('draw pairing card %i as a picture, with no buttons or words of their own', (step) => {
    const svg = scene(<PairingStep step={step} />)
    expect(svg.querySelectorAll('text, foreignObject')).toHaveLength(0)
  })

  it('stand both instances of the approval in sight once it has settled, as the logo itself', () => {
    const svg = scene(<PairingStep step={3} />)
    const logos = [...svg.querySelectorAll('svg')]
    expect(logos).toHaveLength(2)
    for (const logo of logos) {
      expect((logo as SVGElement).style.color).toBe('rgb(230, 188, 89)')
      expect(Number(logo.getAttribute('width'))).toBeGreaterThanOrEqual(56)
      // A travelling part rests hidden, and a pop must not hold an svg of its own.
      expect(logo.closest('.glim-travel-parcel, .glim-art-pop, .glim-art-burst')).toBeNull()
    }
    expect(LOGO_GOLD).toBe('#e6bc59')
  })

  it.each([
    ['the welcome sync', <WelcomeStep step={3} />],
    ['the approval', <PairingStep step={3} />],
  ])('keep %s travelling as GlimStone travel pictures do', (_, picture) => {
    const svg = scene(picture)
    expect(svg.classList).toContain('glim-travel')
    expect(svg.querySelectorAll('.glim-travel-parcel')).toHaveLength(1)
    expect(svg.querySelector('.glim-travel-station > [data-part]')).not.toBeNull()
  })

  it.each([
    ...steps.map((step) => [`welcome card ${step}`, <WelcomeStep step={step} />] as const),
    ...steps.map((step) => [`pairing card ${step}`, <PairingStep step={step} />] as const),
  ])('stand %s free of any line under, around or between its things', (_, picture) => {
    const svg = scene(picture)
    expect(svg.querySelector('[data-part="plinth"], [data-part="way"]')).toBeNull()
    expect(svg.querySelectorAll('.glim-travel-line, .glim-travel-ring, [stroke-dasharray]')).toHaveLength(0)
  })
})

describe('the empty pictures', () => {
  it.each(EMPTY_KINDS)('keep the %s card quiet but for its drifting marks and circling sparks', (kind) => {
    const svg = scene(<EmptyPicture kind={kind} />)
    expect(svg.querySelectorAll('.glim-art-orbit').length).toBeGreaterThanOrEqual(1)
    // A spark never stands alone: it keeps a plus, a mark or a second spark company.
    expect(svg.querySelectorAll('.glim-art-pop.glim-art-idle, .glim-art-orbit').length).toBeGreaterThanOrEqual(2)
    expect(svg.querySelectorAll('.glim-art-turn, .glim-art-draw, .glim-art-burst')).toHaveLength(0)
  })

  it.each(EMPTY_KINDS)('stand the %s picture free of any line, with no plinth under it and no cable', (kind) => {
    const svg = scene(<EmptyPicture kind={kind} />)
    expect(svg.querySelector('[data-part="plinth"]')).toBeNull()
    // Only the thing's own parts are stroked, a bucket's handle or a clock's hands.
    for (const stroked of svg.querySelectorAll("[class*='glim-art-stroke']")) {
      expect(stroked.closest('[data-part="body"], [data-part="mark"]')).not.toBeNull()
    }
  })
})

describe('the learning rings', () => {
  it('ring each job round a disc that pops in as the page shows', () => {
    const { container } = render(<LearningRings learning={[{ job: 'photos', runs: 3 }]} onOpen={() => undefined} />)
    const pop = container.querySelector('li svg.glim-art .glim-art-pop')
    expect(pop).not.toBeNull()
    expect(pop!.querySelector('.glim-art-fill-stone')).not.toBeNull()
  })
})
