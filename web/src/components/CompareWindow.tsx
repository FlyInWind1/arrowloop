import { useEffect, useState, type ReactNode } from 'react'

import { Dialog } from './Dialog'
import { IconExpand, IconInfo, IconKeepBoth, IconKeepLeft, IconKeepRight, IconWarning } from './glyphs'
import { Badge } from '../lib/glimstone/Badge'
import { Button } from '../lib/glimstone/Button'
import { IconClose } from '../lib/glimstone/glyphs'
import { InfoBubble } from '../lib/glimstone/InfoBubble'
import { api, type OpenConflict, type Resolution } from '../lib/api'
import { bytes } from '../lib/bytes'
import { compareView, diffRows, lineDiff, type ComparedSide, type Comparison, type DiffLine } from '../lib/compare'
import { newerSide } from '../lib/conflicts'
import { useT, type TranslationKey } from '../lib/i18n'

type Side = 'left' | 'right'

const SIDES: Side[] = ['left', 'right']

const SIDE_NAME: Record<Side, TranslationKey> = { left: 'edit.left', right: 'edit.right' }

const ONLY: Record<Side, TranslationKey> = { left: 'compare.onlyLeft', right: 'compare.onlyRight' }

const nameOf = (path: string) => path.split('/').pop() ?? path

/**
 * The two versions of one conflict in a window of their own: two texts line
 * by line, two pictures next to each other, and of anything else, or of a
 * version too large to read, the details of each side. The answers the
 * conflict's card offers stand at the window's foot, so the version can be
 * kept right where it was looked at.
 */
export function CompareWindow({
  conflict: c,
  places,
  hueIndex,
  busy,
  onKeep,
  onClose,
}: {
  conflict: OpenConflict
  /** Where each side lives, as the card names it. */
  places: { left?: string; right?: string }
  hueIndex?: number
  /** A decision is under way, so the answers wait. */
  busy: boolean
  onKeep: (keep: Resolution) => void
  onClose: () => void
}) {
  const { t } = useT()
  const [got, setGot] = useState<Comparison | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let gone = false
    api.compareConflict(c.job, c.copy).then(
      (answer) => !gone && setGot(answer),
      (e: unknown) => !gone && setError((e as Error).message),
    )
    return () => {
      gone = true
    }
  }, [c.job, c.copy])

  const newer = newerSide(c)
  const answer = (keep: Resolution, label: TranslationKey, glyph: ReactNode) => (
    <Button
      key={keep}
      label={t(label)}
      labelKey={label}
      glyph={glyph}
      tone={keep === newer ? 'accent' : 'neutral'}
      busy={busy}
      disabled={busy || (!got && !error)}
      onClick={() => onKeep(keep)}
    />
  )
  const footer = (
    <>
      <span className="me-auto">
        <Button label={t('common.close')} labelKey="common.close" glyph={<IconClose />} onClick={onClose} />
      </span>
      {answer('left', 'conflict.answerLeft', <IconKeepLeft />)}
      {answer('both', 'conflict.answerBoth', <IconKeepBoth />)}
      {answer('right', 'conflict.answerRight', <IconKeepRight />)}
    </>
  )

  return (
    <Dialog title={t('compare.open')} hueIndex={hueIndex} width="widest" sizeKey="compare" onClose={onClose} footer={footer}>
      <div className="flex flex-col gap-4 pb-2">
        <div className="flex flex-col gap-1">
          <span dir="ltr" className="text-start font-mono text-section font-semibold text-stone-text [overflow-wrap:anywhere]">
            {c.plain}
          </span>
          <span className="text-subline text-stone-textMuted">{c.job}</span>
        </div>
        {error ? (
          <p className="text-subline text-statusFail [overflow-wrap:anywhere]">{t('compare.failed', { error })}</p>
        ) : !got ? (
          <p className="text-body text-stone-textMuted">{t('compare.reading')}</p>
        ) : (
          <Versions got={got} places={places} newer={newer} />
        )}
      </div>
    </Dialog>
  )
}

function Versions({ got, places, newer }: { got: Comparison; places: { left?: string; right?: string }; newer: Side | null }) {
  const { t, lang } = useT()
  const view = compareView(got)
  if (view === 'text') return <TextDiff left={got.left.text ?? ''} right={got.right.text ?? ''} places={places} />
  if (view === 'picture') {
    return (
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        {SIDES.map((side) => (
          <figure key={side} className="m-0 flex flex-col gap-1.5">
            <img
              src={got[side].picture}
              alt={t(SIDE_NAME[side])}
              className="block h-[420px] w-full rounded-card bg-stone-surface2 object-contain"
            />
            <figcaption className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-subline text-stone-textSub">
              <b className="font-semibold text-stone-text">{t(SIDE_NAME[side])}</b>
              {newer === side && <Badge tone="ok">{t('conflict.newer')}</Badge>}
              <span className="glim-num">{bytes(got[side].size, lang)}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    )
  }
  const large = SIDES.map((s) => got[s]).find((v) => v.tooLarge)
  return (
    <>
      {large ? (
        <Notice warn glyph={<IconWarning />} hint={t('compare.limit', { size: bytes(large.limit ?? 0, lang) })}>
          {t('compare.tooLarge')}
        </Notice>
      ) : (
        <Notice glyph={<IconInfo />}>{t('compare.noLines')}</Notice>
      )}
      <Details got={got} places={places} newer={newer} />
    </>
  )
}

function Notice({ warn = false, glyph, hint, children }: { warn?: boolean; glyph: ReactNode; hint?: string; children: ReactNode }) {
  return (
    <div className={`flex items-center gap-2.5 rounded-card px-3.5 py-2.5 text-body ${warn ? 'bg-statusWarnBg' : 'bg-stone-surface2'}`}>
      <span className={warn ? 'text-statusWarn' : 'text-stone-textMuted'}>{glyph}</span>
      <span>{children}</span>
      {hint && <InfoBubble tip={hint} />}
    </div>
  )
}

/** Each side's name, size and time next to the other's, with what differs marked. */
function Details({ got, places, newer }: { got: Comparison; places: { left?: string; right?: string }; newer: Side | null }) {
  const { t, lang, locale } = useT()
  const dated = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short' })
  const rows: { label: TranslationKey; of: (v: ComparedSide) => string; ltr?: boolean }[] = [
    { label: 'conflict.namedNow', of: (v) => nameOf(v.path), ltr: true },
    { label: 'conflict.size', of: (v) => bytes(v.size, lang) },
    { label: 'conflict.changed', of: (v) => dated.format(new Date(v.mod)) },
  ]
  return (
    <table className="w-full border-collapse text-subline">
      <thead>
        <tr>
          <th />
          {SIDES.map((side) => (
            <th key={side} className="px-2.5 pb-2 text-start align-top font-normal">
              <span className="glim-eyebrow block">{t(SIDE_NAME[side])}</span>
              {places[side] && (
                <span dir="ltr" className="block text-stone-textSub [overflow-wrap:anywhere]">
                  {places[side]}
                </span>
              )}
              {newer === side && <Badge tone="ok">{t('conflict.newer')}</Badge>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const [left, right] = SIDES.map((s) => row.of(got[s]))
          return (
            <tr key={row.label} className="border-t border-stone-border/60">
              <th scope="row" className="w-36 px-2.5 py-2 text-start align-top font-normal text-stone-textSub">
                {t(row.label)}
              </th>
              {[left, right].map((value, i) => (
                <td key={i} dir={row.ltr ? 'ltr' : undefined} className="px-2.5 py-2 text-start align-top text-stone-text [overflow-wrap:anywhere]">
                  {left !== right ? <mark className="glim-conflict-differs">{value}</mark> : value}
                </td>
              ))}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** Two texts as one column of lines with each side's line numbers, equal runs folded away. */
function TextDiff({ left, right, places }: { left: string; right: string; places: { left?: string; right?: string } }) {
  const { t } = useT()
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const lines = lineDiff(left, right)
  const rows = diffRows(lines, open)
  const toggle = (id: string) =>
    setOpen((was) => {
      const next = new Set(was)
      if (!next.delete(id)) next.add(id)
      return next
    })
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
        {SIDES.map((side) => (
          <span key={side} className="glim-eyebrow">
            {t(SIDE_NAME[side])}
            {places[side] && (
              <>
                {': '}
                <span dir="ltr">{places[side]}</span>
              </>
            )}
          </span>
        ))}
        <span className="ms-auto flex gap-4 text-subline text-stone-textSub">
          {SIDES.map((side) => (
            <span key={side} className="flex items-center gap-1.5">
              <i className="al-diff-key" data-kind={side} />
              {t(ONLY[side])}
            </span>
          ))}
        </span>
      </div>
      {lines.every((l) => l.kind === 'same') && <Notice glyph={<IconInfo />}>{t('compare.sameText')}</Notice>}
      <div dir="ltr" className="al-diff">
        {rows.map((row) =>
          row.kind === 'fold' ? (
            <button
              key={`fold-${row.id}`}
              type="button"
              aria-expanded={row.open}
              className="al-diff-fold"
              onClick={() => toggle(row.id)}
            >
              <IconExpand />
              <span>{row.open ? t('compare.foldSame') : t('compare.sameLines', { count: row.count })}</span>
            </button>
          ) : (
            <Line key={`${row.line.left ?? ''}-${row.line.right ?? ''}`} line={row.line} only={row.line.kind === 'same' ? '' : t(ONLY[row.line.kind])} />
          ),
        )}
      </div>
    </div>
  )
}

function Line({ line, only }: { line: DiffLine; only: string }) {
  return (
    <div className="al-diff-row" data-kind={line.kind}>
      <span className="al-diff-n">{line.left}</span>
      <span className="al-diff-n">{line.right}</span>
      <span className="al-diff-t">
        {only && <span className="sr-only">{only}</span>}
        <span>{line.text || '\u00a0'}</span>
      </span>
    </div>
  )
}
