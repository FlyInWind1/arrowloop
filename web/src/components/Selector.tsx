import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'

import { hueVars } from '../lib/appearance'
import { groupStage } from '../lib/controls'
import { InfoBubble } from '../lib/glimstone/InfoBubble'
import { useLabelMode } from '../lib/glimstone/useLabelMode'
import { oneRowFit, perRowFor } from '../lib/segmentLayout'
import { useRainbow } from './Shell'

/**
 * The one horizontal selector for tabs, filter bars and segmented controls.
 *
 * The big scale pins every segment to the widest label or an app-wide floor,
 * so page-level pickers render equally wide; the small scale skips the
 * pinning, for strips that repeat down a page or sit in a narrow panel. At
 * both scales the strip spans the width of its box and the segments share it,
 * since a strip that stops short leaves a ragged edge down a card of them. A
 * strip at the end of a settings row hugs its segments instead (`hug`), and a
 * route picker that must never wrap keeps to one row (`oneRow`).
 */
export type Option<T extends string> = {
  value: T
  label: string
  icon?: ReactNode
  /**
   * What this one option does, behind an (i) inside its segment, for options
   * that each need their own explanation.
   */
  hint?: string
}

/**
 * The floor for a big selector's segments, matching BombVault's
 * `MIN_PINNED_WIDTH`. A label that needs more still gets it.
 */
const MIN_SEGMENT = 200

/**
 * Where a selector outside Settings starts in the palette, so it does not
 * repeat the colours of the strip beside it. Settings pages give each selector
 * one position of its own instead (`hue`).
 */
export const HUE_OFFSET = {
  direction: 1,
  mode: 2,
  minAge: 3,
  atStart: 4,
} as const

/** The gaps between segments, in pixels: 0.2rem in the well, 0.25rem between chips. */
const WELL_GAP = 3.2
const CHIP_GAP = 4

/** Below this width a selector with long labels sets its segments two to a row. */
const PAIRS_QUERY = '(max-width: 599px)'

function usePhoneWidth(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia?.(PAIRS_QUERY).matches ?? false)
  useLayoutEffect(() => {
    const query = window.matchMedia?.(PAIRS_QUERY)
    if (!query) return
    const follow = () => setPhone(query.matches)
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [])
  return phone
}

export function Selector<T extends string>({
  options,
  value,
  onChange,
  scale = 'big',
  variant = 'well',
  hueOffset = 0,
  hue,
  label,
  labelledBy,
  disabled = false,
  low = false,
  hug = false,
  pairsOnPhone = false,
  stack = false,
  dense = false,
  oneRow = false,
}: {
  options: Option<T>[]
  value: T
  onChange: (next: T) => void
  scale?: 'big' | 'small'
  /**
   * `well` is a groove holding keys: one filled track, idle segments
   * transparent, only the chosen one filled. `chip` has no track; every segment
   * carries its own fill, so the row reads as tabs on the page.
   */
  variant?: 'well' | 'chip'
  /** Where this selector starts in the palette; see HUE_OFFSET. */
  hueOffset?: number
  /**
   * One palette position for every segment, for a selector among others on a
   * settings page: under rainbow each of them wears a colour of its own,
   * counted in the order they stand. It replaces `hueOffset`.
   */
  hue?: number
  label?: string
  /** The id of a visible label, used in place of `label`. */
  labelledBy?: string
  /**
   * Dimmed and inert, for a control whose value comes from elsewhere. It still
   * shows that value, so the card keeps one shape.
   */
  disabled?: boolean
  /**
   * As tall as a field, for a selector in a settings row beside fields and
   * switches. The groove's padding comes off the segments, so the whole
   * control is `--btn-h` high.
   */
  low?: boolean
  /**
   * As wide as its segments, for a selector at the end of a settings row,
   * which has the end of the row rather than the card to itself. Once its
   * segments run out of room they wrap into even rows as wide as the widest.
   */
  hug?: boolean
  /**
   * Two segments to a row below 600px, for labels that run long, such as the
   * Labels selector's: a label that does not fit its half wraps instead of
   * being cut off.
   */
  pairsOnPhone?: boolean
  /**
   * With `hug`: once the segments do not fit side by side, all of them stand
   * under each other, equally wide, instead of wrapping into rows, where three
   * would break two and one.
   */
  stack?: boolean
  /** Lower segments, for a long choice whose segments stand under each other. */
  dense?: boolean
  /**
   * Never more than one row, as BombVault's `fit`. With `hug` the segments
   * are as wide as the widest while that fits. Short of room they size to
   * their labels, then only the chosen one keeps its label, then every one
   * shows its glyph alone, the label staying its name and its bubble.
   */
  oneRow?: boolean
}) {
  const track = useRef<HTMLDivElement>(null)
  const pairs = usePhoneWidth() && pairsOnPhone

  // The stage comes from the labels rather than what is drawn, so the strip
  // keeps its width when the label engine hides the words.
  const stage = useMemo(() => groupStage(options.map((o) => o.label)), [options])

  // Callers build options inline, so the effects key on the labels as one
  // string instead of the array. The newline keeps two label sets that
  // concatenate alike apart.
  const labelKey = options.map((o) => o.label).join('\n')

  // The widest natural segment, measured rather than a flex share: a flex item
  // with a zero basis adds nothing to a shrink-to-fit parent and truncates the
  // widest label.
  const [widest, setWidest] = useState<number | null>(null)
  // The parent's content width. A card's padding is not room: counted as room,
  // it wraps a fourth option.
  const [room, setRoom] = useState(0)

  // Pass 1 drops the measurement when the labels change. A segment with an
  // explicit width measures as that width, so measuring without this grows the
  // strip on every render.
  useLayoutEffect(() => {
    if (scale === 'big') setWidest(null)
  }, [scale, labelKey])

  // Pass 2 measures the natural segments. Both passes are layout effects, so
  // nothing flickers between them.
  useLayoutEffect(() => {
    if (scale !== 'big' || widest !== null || !track.current) return
    let most = 0
    for (const el of track.current.querySelectorAll<HTMLElement>('[data-segment]')) {
      most = Math.max(most, el.getBoundingClientRect().width)
    }
    if (most > 0) setWidest(most)
  }, [scale, widest, labelKey])

  // Each segment's one-line width, read at max-content because a wrapped row
  // grows its segments, and read again once the web font is in.
  const mode = useLabelMode('tabs')
  const [natural, setNatural] = useState<number[] | null>(null)
  useLayoutEffect(() => {
    const el = track.current
    if (!hug || !el) return
    const measure = () => {
      const segs = [...el.querySelectorAll<HTMLElement>('[data-segment]')]
      const own = segs.map((s) => s.style.cssText)
      for (const s of segs) Object.assign(s.style, { flex: 'none', width: 'max-content', minWidth: '0' })
      const widths = segs.map((s) => parseFloat(getComputedStyle(s).width))
      segs.forEach((s, i) => (s.style.cssText = own[i] ?? ''))
      setNatural((was) => (was?.join() === widths.join() ? was : widths))
    }
    measure()
    void document.fonts?.ready.then(measure)
  }, [hug, labelKey, mode])

  // A one-row strip reads each segment with its label on one line and with its
  // glyph alone, a label it has hidden put back on screen for the reading.
  const [rowWidths, setRowWidths] = useState<{ oneLine: number[]; glyph: number[] } | null>(null)
  useLayoutEffect(() => {
    const el = track.current
    if (!oneRow || !el) return
    const measure = () => {
      const segs = [...el.querySelectorAll<HTMLElement>('[data-segment]')]
      const labels = segs.map((s) => s.querySelector<HTMLElement>('.glim-tab-label'))
      const own = segs.map((s) => s.style.cssText)
      const hidden = labels.filter((l) => l?.classList.contains('sr-only'))
      for (const l of hidden) l!.classList.remove('sr-only')
      for (const s of segs) Object.assign(s.style, { flex: 'none', width: 'max-content', minWidth: '0', maxWidth: 'none' })
      const width = () => segs.map((s) => parseFloat(getComputedStyle(s).width))
      const oneLine = width()
      for (const l of labels) if (l) l.style.display = 'none'
      const glyph = segs.map((s, i) => (s.querySelector('.glim-tab-glyph') ? width()[i]! : oneLine[i]!))
      for (const l of labels) if (l) l.style.display = ''
      for (const l of hidden) l!.classList.add('sr-only')
      segs.forEach((s, i) => (s.style.cssText = own[i] ?? ''))
      setRowWidths((was) => (was && was.oneLine.join() === oneLine.join() && was.glyph.join() === glyph.join() ? was : { oneLine, glyph }))
    }
    measure()
    void document.fonts?.ready.then(measure)
  }, [oneRow, labelKey, mode])

  // How many segments share a row depends on the room, so it follows the
  // parent's size and not only the labels.
  useLayoutEffect(() => {
    const parent = track.current?.parentElement
    if (!parent) return
    const measure = () => {
      const pad = getComputedStyle(parent)
      setRoom(parent.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(parent)
    return () => observer.disconnect()
  }, [])

  const n = options.length
  const gap = variant === 'well' ? WELL_GAP : CHIP_GAP
  const inner = room - (variant === 'well' ? 2 * WELL_GAP : 0)
  // The floor is capped at this strip's share of the room, so a narrow column
  // shrinks the segments together before it wraps the last one.
  const share = inner > 0 ? (inner - gap * (n - 1)) / n : Number.POSITIVE_INFINITY
  // A hugging strip's box is as wide as the strip until the row runs out, so
  // the room only falls short of the segments once they no longer fit.
  const crowded =
    hug && !oneRow && natural !== null && inner > 0 && natural.reduce((sum, w) => sum + w, 0) + gap * (n - 1) > inner + 1
      ? natural
      : null
  const pinned =
    !oneRow && scale === 'big' && widest !== null
      ? Math.min(Math.max(widest, MIN_SEGMENT), Math.max(widest, share))
      : crowded
        ? Math.min(Math.max(...crowded), inner)
        : null
  // Once it wraps, the segments share each row evenly and grow to fill it, so
  // no row ends in an empty strip: six that fit four to a row go three and
  // three.
  const perRow = crowded && stack ? 1 : pinned && inner > 0 ? perRowFor(n, inner, pinned, gap) : n

  // Without glyphs on screen a label cannot give way to one, so a strip of
  // words that runs out of room truncates them instead.
  const chosenIndex = options.findIndex((o) => o.value === value)
  const glyphsShown = mode !== 'text' && options.every((o) => !!o.icon)
  const fit = oneRow && rowWidths && inner > 0 ? oneRowFit(inner, gap, rowWidths.oneLine, rowWidths.glyph, chosenIndex) : 'even'
  const rowFit = !glyphsShown && (fit === 'chosen' || fit === 'glyphs') ? 'content' : fit
  // Even shares hug at the widest label, raised to the app-wide floor where
  // the row holds that many.
  const evenWidth =
    oneRow && rowWidths && inner > 0 ? Math.min(Math.max(Math.max(...rowWidths.oneLine), MIN_SEGMENT), share) : null

  // Every segment reads a rainbow position, so the strip repaints when the
  // mode changes.
  useRainbow()
  // In glyph mode a segment with a glyph shows no words, so its name moves
  // into the hover bubble. Reactive brings the words back on hover itself.
  const glyphOnly = mode === 'glyph'

  return (
    <div
      ref={track}
      role="tablist"
      aria-label={label}
      aria-labelledby={labelledBy}
      className={
        `${hug && !pairs && (!oneRow || rowFit === 'even') ? 'w-fit max-w-full' : 'w-full'} ${pairs ? 'items-stretch ' : ''}${
          variant === 'well' ? 'glim-sel glim-sel--well glim-well flex gap-[0.2rem] p-[0.2rem]' : 'glim-sel glim-sel--chip flex gap-1'
        } ${oneRow ? 'flex-nowrap' : 'flex-wrap'} contain-none`
      }
      style={{
        borderRadius: variant === 'well' ? 'var(--radius-pill)' : undefined,
        pointerEvents: disabled ? 'none' : undefined,
      }}
    >
      {options.map((o, i) => {
        const active = o.value === value
        const squeezed = oneRow && !!o.icon && glyphsShown && (rowFit === 'glyphs' || (rowFit === 'chosen' && !active))
        return (
          <button
            key={o.value}
            data-segment
            role="tab"
            aria-selected={active}
            data-tip={(glyphOnly && o.icon) || squeezed ? o.label : undefined}
            onClick={() => onChange(o.value)}
            style={{
              // Each segment takes its own palette position. It sits on the
              // segment because `.glim-hue` rebinds the accent for the fill,
              // the ink and the focus ring together.
              ...(hueVars(hue ?? i + hueOffset) as CSSProperties),
              // The full control radius, as BombVault uses; subtracting the
              // well's padding left the strip looking square at the Soft stage.
              borderRadius: 'var(--radius-pill)',
              ...(oneRow
                ? rowFit === 'even'
                  ? { flex: 'none', width: evenWidth ?? undefined }
                  : rowFit === 'chosen' && active
                    ? { flex: 'none' }
                    : { flex: rowFit === 'content' ? '1 1 auto' : '1 1 0', minWidth: 0 }
                : pairs
                ? { flex: '1 0 calc(50% - 0.25rem)', minWidth: 0 }
                : pinned !== null
                ? {
                    // The basis leaves one gap of slack so rounding cannot
                    // push a full row's last segment down; growth takes it
                    // back.
                    minWidth: pinned,
                    flex: `1 0 calc((100% - ${perRow} * ${gap}px) / ${perRow})`,
                  }
                : scale === 'big'
                  ? { flex: 'none' }
                  : { minWidth: `calc(var(--btn-w-${stage}) / ${n})`, flex: '1 0 auto' }),
            }}
            className={[
              'glim-hue glim-hue-icon glim-tab glim-sel-seg inline-flex items-center justify-center gap-1.5 px-3 text-meta',
              // A height token rather than padding, so every strip is exactly
              // the same height.
              // A pair grows with a label that wraps instead of cutting it off.
              pairs
                ? 'min-h-[calc(var(--btn-h)-0.4rem)] py-1 text-center'
                : dense
                ? 'h-7'
                : low
                ? variant === 'well'
                  ? 'h-[calc(var(--btn-h)-0.4rem)]'
                  : 'h-[var(--btn-h)]'
                : 'h-[var(--badge-md)]',
              '[transition:background-color_var(--motion-content-dur)_var(--motion-ease)]',
              // GlimStone draws the idle segments and the chosen one's tint.
              disabled ? (active ? 'bg-off font-medium text-off' : 'bg-transparent font-medium text-off') : active ? 'glim-active font-semibold' : 'font-medium',
            ].join(' ')}
          >
            {o.icon && (
              <span className="glim-tab-glyph" aria-hidden>
                {o.icon}
              </span>
            )}
            <span className={`glim-tab-label${squeezed ? ' sr-only' : oneRow ? ' truncate' : ''}`}>{o.label}</span>
            {o.hint && (
              // Reading the explanation must not choose the option, by pointer
              // or by key.
              <span
                className="inline-flex"
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return
                  e.preventDefault()
                  e.stopPropagation()
                }}
              >
                <InfoBubble tip={o.hint} onAccent={active && !disabled} />
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
