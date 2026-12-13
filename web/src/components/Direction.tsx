import type { CSSProperties, ReactNode } from 'react'

import { groupStage } from '../lib/controls'
import { KEY_CONTROL_H } from './Field'
import { IconBothWays, IconToLeft, IconToRight } from './glyphs'
import { useT, type TranslationKey } from '../lib/i18n'
import type { Direction } from '../lib/api'

/**
 * Which way a job may write, drawn as arrows because they take the same room
 * in every language. The word stays as the hover bubble and accessible name.
 */
export const DIRECTIONS: Direction[] = ['both', 'leftToRight', 'rightToLeft']

export const directionKey: Record<Direction, TranslationKey> = {
  both: 'direction.both',
  leftToRight: 'direction.toRight',
  rightToLeft: 'direction.toLeft',
}

export function DirectionGlyph({
  direction,
  size,
  flowing,
}: {
  direction: Direction
  size?: number
  /** While the job runs, its arrows move toward the side the files go to. */
  flowing?: boolean
}) {
  if (flowing) return <FlowArrows direction={direction} size={size} />
  // Where the two sides are set larger, the arrow between them grows too.
  const box = size ? { width: size, height: size } : {}
  if (direction === 'leftToRight') return <IconToRight {...box} />
  if (direction === 'rightToLeft') return <IconToLeft {...box} />
  return <IconBothWays {...box} />
}

/** The app's direction arrow (IconToRight's drawing), pointing up in a 14 by 14 box. */
const ARROW =
  'M6.64645 0.146447c0.19526 -0.1952625 0.51184 -0.1952625 0.7071 0L10.8536 3.64645c0.143 0.143 0.1857 0.35805 0.1083 0.54489 -0.0774 0.18684 -0.2597 0.30866 -0.4619 0.30866H8V13c0 0.5523 -0.44772 1 -1 1 -0.55229 0 -1 -0.4477 -1 -1V4.5H3.5c-0.20223 0 -0.38455 -0.12182 -0.46194 -0.30866 -0.07739 -0.18684 -0.03461 -0.40189 0.10839 -0.54489l3.5 -3.500003Z'
/** The arrow's head alone, pointing right, 5 wide and 8 tall. */
const HEAD = 'M0.9 0.3L4.6 3.4Q5 4 4.6 4.6L0.9 7.7Q0 8.3 0 7.2V0.8Q0 -0.3 0.9 0.3Z'

/** How a running job's arrows move: heads lighting up in turn, the arrow gliding across, or the arrow pushing toward its side. */
export type FlowKind = 'wave' | 'glide' | 'nudge'

/** One lane of a running job, drawn pointing right in a 20 by 10 band and
 *  mirrored for a lane toward the left (`.al-flow` in index.css). */
function Lane({ kind, toward }: { kind: FlowKind; toward: 'left' | 'right' }) {
  const moving = (k: number, child: ReactNode, x: number, y: number) => (
    <g key={k} className={`al-flow al-flow-${kind}`} data-k={k} style={{ '--k': k } as CSSProperties}>
      <g transform={`translate(${x} ${y})`}>{child}</g>
    </g>
  )
  return (
    <g data-lane={toward} transform={toward === 'left' ? 'translate(20 0) scale(-1 1)' : undefined}>
      {kind === 'wave'
        ? [0, 1, 2].map((k) => moving(k, <path className="glim-art-fill-accent" d={HEAD} />, 3 + k * 5.5, 1))
        : moving(0, <path className="glim-art-fill-accent" fillRule="evenodd" d={ARROW} transform="rotate(90 7 7)" />, 3, -2)}
    </g>
  )
}

/** A running job's direction as arrows that show where the files go: one
 *  lane toward that side, or one each way, the right above the left, for a
 *  job that syncs both ways. At rest the arrows stand still and still point the way. */
export function FlowArrows({ direction, kind = 'wave', size = 20 }: { direction: Direction; kind?: FlowKind; size?: number }) {
  const lane = (toward: 'left' | 'right', y: number, scale: number) => (
    <g transform={`translate(${10 - 10 * scale} ${y}) scale(${scale})`}>
      <Lane kind={kind} toward={toward} />
    </g>
  )
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" className="glim-art shrink-0">
      {direction === 'both' ? (
        <>
          {lane('right', 1.5, 0.75)}
          {lane('left', 11, 0.75)}
        </>
      ) : (
        lane(direction === 'leftToRight' ? 'right' : 'left', 5, 1)
      )}
    </svg>
  )
}

/** The direction of a job as it appears between the two sides in a list. */
export function DirectionMark({ direction, size }: { direction: Direction; size?: number }) {
  const { t } = useT()
  const name = t(directionKey[direction])
  return (
    <span
      className="inline-flex shrink-0 items-center text-stone-textMuted"
      data-tip={name}
      aria-label={name}
      role="img"
    >
      <DirectionGlyph direction={direction} size={size} />
    </span>
  )
}

/** The next direction in the cycle, wrapping back to both ways. */
export function nextDirection(current: Direction): Direction {
  const at = DIRECTIONS.indexOf(current)
  return DIRECTIONS[(at + 1) % DIRECTIONS.length]
}

/**
 * The editable direction, between the two sides it relates. It names the
 * current answer in words beside the arrow, since an arrow alone is easy to
 * pass over. Clicking or an arrow key cycles through the three answers.
 *
 * It stands on the neutral ground with the arrow in the accent, since the
 * window's one filled accent button is Save (GlimStone rule 3).
 */
export function DirectionSwitch({
  direction,
  onChange,
  vertical = false,
}: {
  direction: Direction
  onChange: (next: Direction) => void
  /** The sides stand above each other, left on top, so the arrow points down for left to right. */
  vertical?: boolean
}) {
  const { t } = useT()
  const name = t(directionKey[direction])
  // At least as wide as the longest of the three names, so the button does
  // not change size while it cycles.
  const stage = groupStage(DIRECTIONS.map((d) => t(directionKey[d])))

  return (
    <button
      type="button"
      onClick={() => onChange(nextDirection(direction))}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault()
          onChange(nextDirection(direction))
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault()
          // Two steps forward in a three-cycle is one step back.
          onChange(nextDirection(nextDirection(direction)))
        }
      }}
      aria-label={`${t('direction.label')}: ${name}`}
      className={`glim-btn glim-btn-key glim-btn-neutral glim-btn--neutral inline-flex ${KEY_CONTROL_H} shrink-0 items-center justify-center gap-2 px-4 text-body font-medium`}
      style={{ borderRadius: 'var(--radius-pill)', minWidth: `var(--btn-w-${stage})` }}
    >
      <span
        key={direction}
        className={`glim-btn-glyph al-way-glyph text-accentGlyph${vertical ? ' rotate-90' : ''}`}
        data-turned={vertical || undefined}
        aria-hidden
      >
        {/* No size prop: `.glim-btn-key` sizes the mark in CSS, which a width
            attribute on the svg would lose to anyway. */}
        <DirectionGlyph direction={direction} />
      </span>
      <span>{name}</span>
    </button>
  )
}
