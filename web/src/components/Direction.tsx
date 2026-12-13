import type { CSSProperties } from 'react'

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
  /** While the job runs, small parcels travel a track the way the files go. */
  flowing?: boolean
}) {
  if (flowing) return <TransferFlow direction={direction} size={size} />
  // Where the two sides are set larger, the arrow between them grows too.
  const box = size ? { width: size, height: size } : {}
  if (direction === 'leftToRight') return <IconToRight {...box} />
  if (direction === 'rightToLeft') return <IconToLeft {...box} />
  return <IconBothWays {...box} />
}

/** One lane of a running job: a track, a tip where the files arrive, and the
 *  parcels on their way there (`.al-parcel` in index.css). */
function Lane({ y, toward, parcels }: { y: number; toward: 'left' | 'right'; parcels: number }) {
  const tip = toward === 'right' ? `M15.5 ${y - 3}L19 ${y}L15.5 ${y + 3}Z` : `M4.5 ${y - 3}L1 ${y}L4.5 ${y + 3}Z`
  return (
    <g data-lane={toward}>
      <rect className="glim-art-fill-stone-shade" x="2" y={y - 0.75} width="16" height="1.5" rx="0.75" />
      <path data-tip={toward} className="glim-art-fill-accent" d={tip} />
      {Array.from({ length: parcels }, (_, k) => (
        <g
          key={k}
          className="al-parcel"
          data-way={toward}
          style={{ '--parcel': k, '--parcels': parcels, '--parcel-at': `${(k - (parcels - 1) / 2) * 7}px` } as CSSProperties}
        >
          <rect className="glim-art-fill-accent-shade" x="8" y={y - 2} width="4" height="4" rx="1" />
          <path className="glim-art-fill-accent" d={`M9 ${y - 2}H12L8 ${y + 2}V${y - 1}Q8 ${y - 2} 9 ${y - 2}Z`} />
        </g>
      ))}
    </g>
  )
}

/** A running job's direction as a small house picture: parcels travelling a
 *  track toward the side the files go to, a lane each way for both ways. At
 *  rest the parcels stand spread along the track, so the tips alone tell the way. */
function TransferFlow({ direction, size = 20 }: { direction: Direction; size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" className="glim-art shrink-0">
      {direction === 'both' ? (
        <>
          <Lane y={6} toward="right" parcels={2} />
          <Lane y={14} toward="left" parcels={2} />
        </>
      ) : (
        <Lane y={10} toward={direction === 'leftToRight' ? 'right' : 'left'} parcels={2} />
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
