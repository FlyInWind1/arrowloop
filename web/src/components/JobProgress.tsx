import { Pace } from './Pace'
import type { RunEvent } from '../lib/api'
import { translateSide, useT } from '../lib/i18n'
import { percent, shareOf } from '../lib/progressShare'
import { stageKey } from '../lib/readingStage'
import { stepKey } from '../lib/runStep'

/**
 * What a run or a preview is doing: the stage while it reads or the step a run
 * works on, the file it is on, a bar in the accent with its share, and its
 * pace. A listing measured against the last run stops short of full, since this
 * one may hold more; with nothing to measure against the bar is indeterminate.
 * waiting is what the line says before the first event.
 */
export function JobProgress({ event, speed, waiting }: { event?: RunEvent; speed?: number; waiting: string }) {
  const { t, lang } = useT()
  const total = event?.total ?? 0
  const done = event?.done ?? 0
  const measured = shareOf(event ?? {})
  const known = measured !== null
  const share = measured ?? 0
  const format = new Intl.NumberFormat(lang)
  const counts = { done: format.format(done), total: format.format(total) }

  let words = event ? t('progress.starting') : waiting
  if (known) words = `${t(event?.guess ? 'progress.about' : 'progress.of', counts)} · ${percent(share, lang)}`
  else if (event?.stage) words = t('progress.found', counts)

  return (
    <section className="glim-well flex flex-col gap-1.5 rounded-card p-4" aria-live="polite">
      {(event?.stage || event?.phase === 'progress') && (
        <p className="text-subline text-stone-textSub">
          {t(event.stage ? stageKey(event.stage, event.side) : stepKey(event.kind, (speed ?? 0) > 0))}
        </p>
      )}
      {event?.path && (
        <p className="flex min-w-0 items-center gap-1.5 text-subline text-stone-textMuted">
          <span className="truncate font-mono" title={event.path}>
            {event.path}
          </span>
          {event.side && <span className="shrink-0">{translateSide(t, event.side as 'left' | 'right')}</span>}
        </p>
      )}
      <div className="flex items-center gap-2">
        <div
          className="glim-meter h-1 min-w-0 flex-1 overflow-hidden rounded-[var(--radius-pill)] bg-stone-surface3"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={known ? 100 : undefined}
          aria-valuenow={known ? Math.round(share * 100) : undefined}
        >
          <div
            className={`h-full bg-accent transition-[width] ${known ? '' : 'glim-indeterminate'}`}
            style={{ width: known ? `${share * 100}%` : '35%' }}
          />
        </div>
        <span className="shrink-0 text-meta tabular-nums text-stone-textMuted">{words}</span>
      </div>
      <Pace event={event} speed={speed} />
    </section>
  )
}
