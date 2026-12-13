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
  /** While the job runs, small parcels travel the way the files go. */
  flowing?: boolean
}) {
  if (flowing) return <TransferFlow direction={direction} size={size} />
  // Where the two sides are set larger, the arrow between them grows too.
  const box = size ? { width: size, height: size } : {}
  if (direction === 'leftToRight') return <IconToRight {...box} />
  if (direction === 'rightToLeft') return <IconToLeft {...box} />
  return <IconBothWays {...box} />
}

/** One lane of a running job: the tip where the files arrive, a glint that
 *  flashes there as each parcel lands, and the parcels on their way
 *  (`.al-parcel` in index.css). */
function Lane({ y, toward, parcels }: { y: number; toward: 'left' | 'right'; parcels: number }) {
  const right = toward === 'right'
  const tip = right ? `M15.5 ${y - 3}L19 ${y}L15.5 ${y + 3}Z` : `M4.5 ${y - 3}L1 ${y}L4.5 ${y + 3}Z`
  const gx = right ? 17.5 : 2.5
  const gy = y - 4.5
  return (
    <g data-lane={toward} style={{ '--way': right ? 1 : -1, '--parcels': parcels } as CSSProperties}>
      {Array.from({ length: parcels }, (_, k) => (
        <g
          key={k}
          className="al-parcel"
          style={{ '--parcel': k, '--parcel-at': `${(k - (parcels - 1) / 2) * 6 - (right ? 1 : -1)}px` } as CSSProperties}
        >
          <rect className="glim-art-fill-accent-shade" x="7.5" y={y - 2.5} width="5" height="5" rx="1.2" />
          <path className="glim-art-fill-accent" d={`M8.7 ${y - 2.5}H12.5L7.5 ${y + 2.5}V${y - 1.3}Q7.5 ${y - 2.5} 8.7 ${y - 2.5}Z`} />
        </g>
      ))}
      <path data-tip={toward} className="al-flow-tip glim-art-fill-accent" d={tip} />
      <path
        className="al-flow-glint glim-art-fill-accent"
        d={`M${gx} ${gy - 2}Q${gx} ${gy} ${gx + 2} ${gy}Q${gx} ${gy} ${gx} ${gy + 2}Q${gx} ${gy} ${gx - 2} ${gy}Q${gx} ${gy} ${gx} ${gy - 2}Z`}
      />
    </g>
  )
}

/** A running job's direction as a small house picture: parcels rise out of
 *  the depth at the far end, swing forward and land flat in the tip on the
 *  side the files go to, which pops as each one arrives. Both ways runs a lane
 *  each way. At rest the parcels stand spread out, so the tips alone tell the way. */
function TransferFlow({ direction, size = 20 }: { direction: Direction; size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" className="glim-art shrink-0 overflow-visible">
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
