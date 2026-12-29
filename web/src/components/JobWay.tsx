import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'

import { LitPath } from './art'
import { brandMark } from './brandMarks'
import { DirectionSwitch } from './Direction'
import { Text } from './Field'
import { FolderPicker, type Known } from './FolderPicker'
import { IconFolder, IconTabStorage } from './glyphs'
import type { Direction, Remote } from '../lib/api'
import { hueVars } from '../lib/appearance'
import { placeOf } from '../lib/entryLabel'
import { FieldError } from '../lib/glimstone/FieldError'
import { useHost } from '../lib/host'
import { useT } from '../lib/i18n'
import { isLocalTarget } from '../lib/localTarget'
import { remoteOf } from '../lib/side.data'
import { usePlaces, type PlacedTarget } from '../lib/places'

/**
 * The row's width below which the two sides stand one above the other, where
 * two cards beside the direction would leave a path a handful of characters.
 */
export const WAY_STACK_PX = 680

export function wayStacks(width: number): boolean {
  return width < WAY_STACK_PX
}

/** Whether the element is narrow enough to stack the sides, following it as it resizes. */
export function useStacked(el: RefObject<HTMLElement | null>): boolean {
  const [stacked, setStacked] = useState(false)
  useLayoutEffect(() => {
    const node = el.current
    if (!node) return
    setStacked(wayStacks(node.clientWidth))
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width
      if (width !== undefined) setStacked(wayStacks(width))
    })
    watch.observe(node)
    return () => watch.disconnect()
  }, [el])
  return stacked
}

type Side = 'left' | 'right'

/** Whether files of a job going `direction` arrive on `side`. */
export function arrivesAt(direction: Direction, side: Side): boolean {
  return direction === 'both' || (direction === 'leftToRight') === (side === 'right')
}

/**
 * Both sides of a job with the direction between them, which is how the job
 * reads: from here, that way, to there. Narrow, the sides stack and the arrow
 * turns to point from the upper one to the lower one.
 *
 * The sides keep their places in a right-to-left language too: they are
 * called left and right, and the arrows say "to the right".
 */
export function JobWay({
  left,
  right,
  direction,
  onLeft,
  onRight,
  onDirection,
  known,
  remotes,
  problem,
}: {
  left: string
  right: string
  direction: Direction
  onLeft: (path: string) => void
  onRight: (path: string) => void
  onDirection: (next: Direction) => void
  known: Known[]
  remotes: Remote[]
  /** Why one of the sides cannot be taken, said under that side. */
  problem?: { side: Side; text: string }
}) {
  const { t } = useT()
  const row = useRef<HTMLDivElement>(null)
  const stacked = useStacked(row)
  return (
    <div
      ref={row}
      data-new="job-window"
      data-stacked={stacked || undefined}
      className={`al-bridge ${stacked ? 'flex flex-col items-stretch' : 'grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] [direction:ltr]'}`}
    >
      <SideCard
        label={t('edit.left')}
        path={left}
        onChange={onLeft}
        known={known}
        remotes={remotes}
        problem={problem?.side === 'left' ? problem.text : undefined}
      />
      <WayLink direction={direction} onChange={onDirection} stacked={stacked} />
      <SideCard
        label={t('edit.right')}
        path={right}
        onChange={onRight}
        known={known}
        remotes={remotes}
        problem={problem?.side === 'right' ? problem.text : undefined}
      />
    </div>
  )
}

/**
 * The direction switch with a flat arrow body joining it to each side, ending
 * in a head where files arrive. Whenever the direction changes, and once as
 * the window opens, the bodies grow out of the switch (`.al-way` in index.css).
 * Where the sides stack, the switch stands alone, as in the phone app.
 */
function WayLink({ direction, onChange, stacked }: { direction: Direction; onChange: (next: Direction) => void; stacked: boolean }) {
  const [initial] = useState(direction)
  const opening = useRef(true)
  if (direction !== initial) opening.current = false
  return (
    <div
      className={`al-way glim-hue flex items-center justify-center ${stacked ? 'my-3' : ''}`}
      data-way={direction}
      data-opening={opening.current || undefined}
      style={hueVars(0) as CSSProperties}
    >
      {stacked ? null : <Track side="left" direction={direction} />}
      <DirectionSwitch direction={direction} onChange={onChange} vertical={stacked} />
      {stacked ? null : <Track side="right" direction={direction} />}
    </div>
  )
}

/** How long a body is, on a box 24 across. */
const LONG = 52

/** The outline of a body, as points along it from the switch and across it,
 *  with a head at the far end where files arrive. */
function body(head: boolean): [along: number, across: number][] {
  if (!head) return [[0, 8], [LONG, 8], [LONG, 16], [0, 16]]
  return [[0, 8], [LONG - 12, 8], [LONG - 12, 2], [LONG, 12], [LONG - 12, 22], [LONG - 12, 16], [0, 16]]
}

/**
 * The stretch of the link between the switch and one side, in the flat lit
 * style of the house pictures. It is keyed on the direction, so a change
 * grows it afresh.
 */
function Track({ side, direction }: { side: Side; direction: Direction }) {
  const head = arrivesAt(direction, side)
  const points = body(head).map(([along, across]) => `${side === 'left' ? LONG - along : along} ${across}`)
  return (
    <svg
      viewBox={`0 0 ${LONG} 24`}
      className="al-way-track glim-art"
      data-side={side}
      data-head={head || undefined}
      aria-hidden="true"
    >
      <g key={direction} className="al-way-grow">
        <LitPath tone="accent" d={`M${points.join('L')}Z`} box={[0, 2, LONG, 20]} />
      </g>
    </svg>
  )
}

/** The mark and the name a side goes by: a target's own logo, or a folder on this device. */
export function placeFace(path: string, remotes: PlacedTarget[], drives: { id: string; label: string }[]): { mark: ReactNode; name: string | null } {
  if (!path) return { mark: <IconFolder />, name: null }
  const place = placeOf(path, drives)
  if (place.kind === 'device') return { mark: <IconFolder />, name: null }
  if (place.kind === 'drive') return { mark: <IconTabStorage />, name: place.name }
  const remote = remotes.find((r) => r.name === place.name)
  if (remote && isLocalTarget(remote)) return { mark: <IconFolder />, name: place.name }
  return { mark: (remote?.mark && brandMark(remote.mark)) || <IconTabStorage />, name: place.name }
}

/**
 * One side of the bridge: the logo and name of where it is, which opens the
 * picker that walks this machine, the registered drives and every target, and
 * under them the folder there.
 */
function SideCard({
  label,
  path,
  onChange,
  known,
  remotes,
  problem,
}: {
  label: string
  path: string
  onChange: (next: string) => void
  known: Known[]
  remotes: Remote[]
  problem?: string
}) {
  const { t } = useT()
  const problemId = useId()
  const { drives } = usePlaces()
  const [picking, setPicking] = useState(false)
  const face = placeFace(path, remotes, drives)
  const host = useHost()
  // A folder of another instance is not on this device.
  const here = host.name ? t('job.onInstance', { name: host.name }) : t('side.onDevice')
  const name = face.name ?? (path ? here : t('edit.sideUnset'))
  // On a target the card names it and the field holds the folder there, so a
  // rename of the target never reaches the side, which keeps the target's id.
  const id = remoteOf(path)
  const target = id !== undefined && remotes.some((r) => r.name === id) ? id : undefined
  const folder = target === undefined ? path : path.slice(target.length + 1)

  return (
    <div className="glim-subcard al-way-side rtl:[direction:rtl]">
      <button type="button" className="al-way-face" aria-label={`${label}, ${name}: ${t('pick.open')}`} data-tip={t('pick.open')} onClick={() => setPicking(true)}>
        <span className="al-way-mark">{face.mark}</span>
        <span className={`min-w-0 text-status font-semibold [overflow-wrap:anywhere] ${path ? '' : 'text-stone-textMuted'}`}>{name}</span>
      </button>
      <Text
        value={folder}
        onChange={(next) => onChange(target === undefined ? next : `${target}:${next}`)}
        label={label}
        mono
        problem={problem ? problemId : undefined}
      />
      {problem && <FieldError id={problemId}>{problem}</FieldError>}
      <FolderPicker
        open={picking}
        known={known}
        start={path}
        onClose={() => setPicking(false)}
        onPick={(next) => {
          onChange(next)
          setPicking(false)
        }}
      />
    </div>
  )
}
