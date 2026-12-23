// @vitest-environment jsdom
// The phone draws its empty pictures from the markup the web renders, so the two
// cannot drift apart. The phone has no stylesheet and moves each part on its own,
// so every part goes over as a picture of its own with its classes kept for the
// phone to colour, and with the point its pop and its idling turn about.
// `npx vitest run -u src/components/emptyArt.phone.test.tsx` draws the phone's
// copy afresh after a picture here changed.
import { EMPTY_ART } from '@glimstone/core'
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { EmptyPicture, type EmptyKind } from './emptyArt'

afterEach(cleanup)

/** The kinds the phone's empty cards show. */
const PHONE: EmptyKind[] = ['anomalies', 'cloud', 'conflicts', 'history', 'instances', 'jobs', 'lists', 'preview', 'trash']

type Box = [left: number, top: number, right: number, bottom: number]

const grow = (a: Box | null, b: Box | null): Box | null =>
  !a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]

// Only translate and scale occur in the pictures, so a box stays a box.
function place(box: Box | null, transform: string | null): Box | null {
  if (!box || !transform) return box
  const steps = [...transform.matchAll(/(translate|scale)\(([^)]*)\)/g)].reverse()
  let [l, t, r, b] = box
  for (const [, kind, args] of steps) {
    const [x = 0, y = kind === 'scale' ? x : 0] = args!.split(/[\s,]+/).map(Number)
    if (kind === 'translate') [l, t, r, b] = [l + x, t + y, r + x, b + y]
    else [l, t, r, b] = [l * x, t * y, r * x, b * y]
  }
  return [l, t, r, b]
}

// The extent of an outline from its points, its curves' control points
// included, which is close enough for a centre to turn about.
function pathBox(d: string): Box | null {
  let box: Box | null = null
  let x = 0
  let y = 0
  for (const [, cmd, args] of d.matchAll(/([MLHVQAZ])([^MLHVQAZ]*)/g)) {
    const n = args!.trim() ? args!.trim().split(/[\s,]+/).map(Number) : []
    const points: [number, number][] = []
    if (cmd === 'H') points.push([(x = n[0]!), y])
    else if (cmd === 'V') points.push([x, (y = n[0]!)])
    else if (cmd === 'A') points.push([(x = n[5]!), (y = n[6]!)])
    else for (let k = 0; k + 1 < n.length; k += 2) points.push([(x = n[k]!), (y = n[k + 1]!)])
    for (const [px, py] of points) box = grow(box, [px, py, px, py])
  }
  return box
}

function boxOf(el: Element): Box | null {
  if (el.closest('clipPath')) return null
  let own: Box | null = null
  const n = (name: string) => Number(el.getAttribute(name))
  if (el.tagName === 'circle') own = [n('cx') - n('r'), n('cy') - n('r'), n('cx') + n('r'), n('cy') + n('r')]
  else if (el.tagName === 'rect') own = [n('x'), n('y'), n('x') + n('width'), n('y') + n('height')]
  else if (el.tagName === 'path') own = pathBox(el.getAttribute('d') ?? '')
  for (const child of el.children) own = grow(own, boxOf(child))
  return place(own, el.getAttribute('transform'))
}

const round = (v: number) => Math.round(v * 10) / 10

/** A part as the phone draws it: its markup, clip paths first, and where it turns about. */
function part(el: Element) {
  const box = boxOf(el)!
  const clips = [...el.querySelectorAll('clipPath')]
  clips.forEach((c) => c.remove())
  return {
    markup: clips.map((c) => c.outerHTML).join('') + el.innerHTML,
    at: [round((box[0] + box[2]) / 2), round((box[1] + box[3]) / 2)],
  }
}

function drawn(kind: EmptyKind) {
  const { container } = render(<EmptyPicture kind={kind} />)
  const parts = [...container.querySelectorAll('svg > [data-part]')]
  const named = (name: string) => parts.find((p) => p.getAttribute('data-part') === name)
  const pop = (name: string) => {
    const el = named(name)?.querySelector('.glim-art-pop')
    return el ? part(el) : undefined
  }
  const flat = (name: string) => {
    const el = named(name)
    return el ? part(el).markup : undefined
  }
  return {
    body: flat('body')!,
    detail: flat('detail'),
    add: pop('add'),
    mark: pop('mark'),
    motes: parts.filter((p) => p.getAttribute('data-part') === 'mote').map((p) => part(p.querySelector('.glim-art-orbit')!)),
  }
}

/** GlimStone's own picture of a missing password, whose clip paths stand apart from the parts that use them. */
function missingPassword() {
  const svg = new DOMParser().parseFromString(EMPTY_ART['signin-password'], 'text/html').querySelector('svg')!
  const of = (selector: string) => {
    const el = svg.querySelector(selector)!
    for (const [, id] of el.innerHTML.matchAll(/url\(#([^)]+)\)/g)) el.prepend(svg.querySelector(`#${id}`)!)
    return part(el)
  }
  return { body: of('[data-part="field"]').markup, add: of('[data-part="plus"] .glim-art-pop'), motes: [] }
}

it('hands the phone the empty pictures it shows, part by part', async () => {
  const drawings = { ...Object.fromEntries(PHONE.map((kind) => [kind, drawn(kind)])), password: missingPassword() }
  const file =
    '// Drawn by web/src/components/emptyArt.phone.test.tsx from the web\'s empty\n' +
    '// pictures; run it with -u there after a picture changed.\n' +
    'import type { Drawing } from "./drawing.ts";\n\n' +
    `export const DRAWINGS: Record<${Object.keys(drawings).map((k) => JSON.stringify(k)).join(' | ')}, Drawing> = ${JSON.stringify(drawings, null, 2)};\n`
  await expect(file).toMatchFileSnapshot('../../../mobile/src/pictures/drawings.ts')
})
