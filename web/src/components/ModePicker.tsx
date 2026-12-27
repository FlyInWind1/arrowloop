import { useId, useState, type CSSProperties } from 'react'

import type { Direction, Mode } from '../lib/api'
import { useT } from '../lib/i18n'
import { MODES } from '../lib/modes'
import { rovingKeys } from '../lib/roving'

type Picture = 'both' | Mode

const PICTURES: Picture[] = ['both', ...MODES]

/**
 * What a run does to the two sides, one tile with a picture for each choice. A
 * one-way mode needs a source, so a job that ran both ways takes its left side
 * for it, and the direction switch turns that around. The text below explains
 * the tile being pointed at, or else the chosen one, since two of the modes
 * delete files.
 */
export function ModePicker({
  direction,
  mode,
  onChange,
}: {
  direction: Direction
  mode: Mode
  onChange: (direction: Direction, mode: Mode) => void
}) {
  const { t } = useT()
  const id = useId()
  const [pointed, setPointed] = useState<Picture | null>(null)
  const chosen: Picture = direction === 'both' ? 'both' : mode
  return (
    <div className="flex flex-col gap-4">
      <div role="radiogroup" aria-label={t('mode.label')} data-new="copy-once" className="al-modes" onKeyDown={rovingKeys}>
        {PICTURES.map((picture) => (
          <Tile
            key={picture}
            picture={picture}
            toLeft={direction === 'rightToLeft'}
            name={t(picture === 'both' ? 'direction.both' : `mode.${picture}`)}
            describedBy={`${id}-${picture}`}
            on={picture === chosen}
            onPoint={(over) => setPointed(over ? picture : null)}
            onPick={() => (picture === 'both' ? onChange('both', 'sync') : onChange(direction === 'both' ? 'leftToRight' : direction, picture))}
          />
        ))}
      </div>
      {/* All five lie on each other, so the longest sets the height and nothing below moves. */}
      <div className="grid text-body text-stone-textSub">
        {PICTURES.map((picture) => (
          <p key={picture} id={`${id}-${picture}`} className={`[grid-area:1/1] ${picture === (pointed ?? chosen) ? '' : 'invisible'}`}>
            {t(`mode.${picture}Text`)}
          </p>
        ))}
      </div>
    </div>
  )
}

/** The files' places from the top of the picture. */
const ROWS = [6, 20, 34, 48]
const SOURCE_X = 4
const TARGET_X = 78

function Files({ x, rows, look }: { x: number; rows: number[]; look: string }) {
  return rows.map((i) => (
    <rect key={i} x={x} y={ROWS[i]} width="38" height="9" rx="3" className={look} style={{ '--i': i } as CSSProperties} />
  ))
}

/**
 * One choice, drawn as the files on both sides after a run: three from the
 * source, and a fourth that only the other side had.
 */
function Tile({
  picture,
  toLeft = false,
  name,
  describedBy,
  on,
  onPoint,
  onPick,
}: {
  picture: Picture
  /** Draws the source on the right. */
  toLeft?: boolean
  name: string
  describedBy: string
  on: boolean
  /** Told when the pointer comes over the tile and when it leaves. */
  onPoint: (over: boolean) => void
  onPick: () => void
}) {
  const both = picture === 'both'
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-describedby={describedBy}
      tabIndex={on ? 0 : -1}
      onPointerEnter={() => onPoint(true)}
      onPointerLeave={() => onPoint(false)}
      onClick={onPick}
      className="al-mode"
    >
      <svg viewBox="0 0 120 63" aria-hidden="true" className="al-mode-art" transform={toLeft ? 'scale(-1 1)' : undefined}>
        <Files x={SOURCE_X} rows={[0, 1, 2]} look={picture === 'move' ? 'al-mode-gone' : 'al-mode-file'} />
        <Files x={TARGET_X} rows={picture === 'once' ? [0, 2] : [0, 1, 2]} look="al-mode-file al-mode-came" />
        {picture === 'once' && <Files x={TARGET_X} rows={[1]} look="al-mode-gone" />}
        {both && <Files x={SOURCE_X} rows={[3]} look="al-mode-other al-mode-came" />}
        <Files x={TARGET_X} rows={[3]} look={picture === 'mirror' ? 'al-mode-dropped' : 'al-mode-other'} />
        <path d="M50 28h14v-6l10 9-10 9v-6H50z" className="al-mode-arrow" />
        {both && <path d="M56 40l-7 6 7 6v-4h10v-4H56z" className="al-mode-arrow" />}
      </svg>
      <span className="text-body font-semibold">{name}</span>
    </button>
  )
}
