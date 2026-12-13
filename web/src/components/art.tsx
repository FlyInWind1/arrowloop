// GlimStone's house pictures, as its motion engine reads them: the svg carries
// ART, each Part comes in from its own depth, and a part's payoff (pop, turn,
// draw, burst) sits on a group inside it. The things they show are drawn once,
// in kit/, from the front in the picture palette, each body split on its
// diagonal into a lit and a shaded half. BombVault draws from the same kit.
import { useId, type ReactNode } from 'react'

export const ART = 'glim-art glim-art-scene'

/** The deepest layer the engine knows. */
export const TOP_LAYER = 7

export function Part({ name, layer = 0, children }: { name: string; layer?: number; children: ReactNode }) {
  return (
    <g data-part={name} className={layer ? `glim-art-l${layer}` : undefined}>
      {children}
    </g>
  )
}

const SOURCES = import.meta.glob<string>('./kit/*.svg', { query: '?raw', import: 'default', eager: true })

export type KitName = 'bin' | 'bucket' | 'cloud' | 'computer' | 'eye' | 'folder' | 'key' | 'letter' | 'padlock' | 'server' | 'sheet'

interface Piece {
  box: number[]
  inner: string
}

const pieces = new Map<string, Piece>()

// A piece drawn whole, or only the named groups of it, such as a cloud without
// what it holds. Defs stay, so the clips of what is left still hold.
function piece(name: KitName, only?: readonly string[]): Piece {
  const key = only ? `${name}:${only.join(',')}` : name
  const known = pieces.get(key)
  if (known) return known
  const doc = new DOMParser().parseFromString(SOURCES[`./kit/${name}.svg`]!, 'image/svg+xml')
  const svg = doc.documentElement
  if (only) {
    for (const el of [...svg.querySelectorAll('[data-kit]')]) {
      if (!only.includes(el.getAttribute('data-kit') ?? '')) el.remove()
    }
  }
  const made = {
    box: svg.getAttribute('viewBox')!.split(' ').map(Number),
    inner: [...svg.children].map((el) => new XMLSerializer().serializeToString(el).replace(/ xmlns="[^"]*"/g, '')).join(''),
  }
  pieces.set(key, made)
  return made
}

/** Kit draws a piece of the kit centred on x, y and `width` wide. */
export function Kit({ name, x, y, width, only }: { name: KitName; x: number; y: number; width: number; only?: readonly string[] }) {
  const id = useId().replace(/[^\w-]/g, '')
  const { box, inner } = piece(name, only)
  const scale = width / box[2]!
  const height = box[3]! * scale
  // A group rather than a nested svg: Firefox misplaces the box of a nested
  // svg, and a pop or a turn around the piece would swing about that box.
  return (
    <g
      transform={`translate(${x - width / 2} ${y - height / 2}) scale(${scale}) translate(${-box[0]!} ${-box[1]!})`}
      dangerouslySetInnerHTML={{ __html: inner.replaceAll('__ID__', id) }}
    />
  )
}

export type Tone = 'accent' | 'stone' | 'ok'

// The lit half of a rounded rectangle: the part above its diagonal from the
// top right corner to the bottom left one, which crosses both corners' arcs.
function litHalf(x: number, y: number, w: number, h: number, rx: number): string {
  const r = Math.min(rx, w / 2, h / 2)
  if (r <= 0) return `M${x} ${y}H${x + w}L${x} ${y + h}Z`
  const t = (r * (w + h - Math.sqrt(2 * w * h))) / (w * w + h * h)
  const n = (v: number) => +v.toFixed(2)
  return (
    `M${n(x + w - t * w)} ${n(y + t * h)}A${r} ${r} 0 0 0 ${n(x + w - r)} ${y}H${n(x + r)}A${r} ${r} 0 0 0 ${x} ${n(y + r)}` +
    `V${n(y + h - r)}A${r} ${r} 0 0 0 ${n(x + t * w)} ${n(y + h - t * h)}Z`
  )
}

type Shape = { x: number; y: number; width: number; height: number; rx?: number } | { cx: number; cy: number; r: number }

/** Lit draws a rectangle or a circle in a colour of the picture palette as
 *  GlimStone's pictures draw a body: flat, its upper left half in the colour
 *  and the rest in the colour's shade. */
export function Lit({ tone, shape }: { tone: Tone; shape: Shape }) {
  let half: string
  if ('r' in shape) {
    const k = shape.r / Math.SQRT2
    half = `M${shape.cx - k} ${shape.cy + k}A${shape.r} ${shape.r} 0 0 1 ${shape.cx + k} ${shape.cy - k}Z`
  } else {
    half = litHalf(shape.x, shape.y, shape.width, shape.height, shape.rx ?? 0)
  }
  const Body = 'r' in shape ? 'circle' : 'rect'
  return (
    <>
      <Body {...shape} className={`glim-art-fill-${tone}-shade`} />
      <path d={half} className={`glim-art-fill-${tone}`} />
    </>
  )
}

/** LitPath draws any outline as Lit draws a rectangle: in the colour's shade,
 *  and lit above the diagonal of its box from the top right to the bottom left. */
export function LitPath({ tone, d, box }: { tone: Tone; d: string; box: [x: number, y: number, width: number, height: number] }) {
  const clip = `lit-${useId().replace(/[^\w-]/g, '')}`
  const [x, y, w, h] = box
  return (
    <>
      <clipPath id={clip}>
        <path d={d} />
      </clipPath>
      <path d={d} className={`glim-art-fill-${tone}-shade`} />
      <path d={`M${x} ${y}H${x + w}L${x} ${y + h}Z`} clipPath={`url(#${clip})`} className={`glim-art-fill-${tone}`} />
    </>
  )
}

/** Seal is the green seal a picture ends on, as GlimStone's safe has it: the
 *  disc pops, then its check draws itself. Two parts, so each plays on its own layer. */
export function Seal({ x, y, r, layer }: { x: number; y: number; r: number; layer: number }) {
  const k = r / 84
  return (
    <>
      <Part name="seal" layer={layer}>
        <g className="glim-art-pop">
          <Lit tone="ok" shape={{ cx: x, cy: y, r }} />
        </g>
      </Part>
      <Part name="check" layer={Math.min(layer + 1, TOP_LAYER)}>
        <g className="glim-art-draw">
          <path
            d={`M${x - 36 * k} ${y + 2 * k}L${x - 10 * k} ${y + 28 * k}L${x + 38 * k} ${y - 26 * k}`}
            pathLength="1"
            fill="none"
            strokeWidth={18 * k}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="glim-art-stroke-cut"
          />
        </g>
      </Part>
    </>
  )
}

/** Plinth is the flat ground a thing `width` wide stands on, its bottom at
 *  `bottom`: narrower than the thing and set a little to the right of its
 *  middle x, as GlimStone's pictures stand their bodies. */
export function Plinth({ x, bottom, width }: { x: number; bottom: number; width: number }) {
  const height = Math.min(width * 0.085, 6)
  return (
    <rect className="glim-art-fill-stone-shade" x={x - width * 0.35} y={bottom - width * 0.02} width={width * 0.8} height={height} rx={height / 2} />
  )
}

/** Mote is a small accent ball, as GlimStone's empty pictures scatter them.
 *  Once it has popped it circles a point below it at an even speed. Nothing
 *  inside the orbit may be a group, or Firefox measures its box wrongly and
 *  flings the spark across the page. */
export function Mote({ x, y, r }: { x: number; y: number; r: number }) {
  const k = r / Math.SQRT2
  return (
    <g className="glim-art-pop">
      <g className="glim-art-orbit">
        <circle cx={x} cy={y} r={r} className="glim-art-fill-accent" />
        <path d={`M${x + k} ${y - k}A${r} ${r} 0 0 1 ${x - k} ${y + k}Z`} className="glim-art-fill-accent-shade" />
      </g>
    </g>
  )
}
