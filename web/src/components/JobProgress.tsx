import { Pace } from './Pace'
import type { RunEvent } from '../lib/api'
import { translateSide, useT } from '../lib/i18n'
import { percent, shareOf } from '../lib/progressShare'
import { stageKey } from '../lib/readingStage'
import { stepKey } from '../lib/runStep'
import { speed as perSecond } from '../lib/speed'
import { useSpeedUnit } from '../lib/speedUnit'

/**
 * What a run or a preview is doing: the stage while it reads or the step a run
 * works on, the file it is on, a bar in the accent with its share, and its
 * pace. A listing measured against the last run stops short of full, since this
 * one may hold more; with nothing to measure against the bar is indeterminate.
 * waiting is what the line says before the first event.
 */
export function JobProgress({ event, speed, waiting }: { event?: RunEvent; speed?: number; waiting: string }) {
  const { t } = useT()
  const { step, words, share } = useProgressText(event, speed, waiting)
  return (
    <section className="glim-well flex flex-col gap-1.5 rounded-card p-4" aria-live="polite">
      {step && <p className="text-subline text-stone-textSub">{step}</p>}
      {event?.path && (
        <p className="flex min-w-0 items-center gap-1.5 text-subline text-stone-textMuted">
          <span className="truncate font-mono" title={event.path}>
            {event.path}
          </span>
          {event.side && <span className="shrink-0">{translateSide(t, event.side as 'left' | 'right')}</span>}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Bar share={share} />
        <span className="shrink-0 text-meta tabular-nums text-stone-textMuted">{words}</span>
      </div>
      <Pace event={event} speed={speed} />
    </section>
  )
}

/**
 * A running job's progress on its card in a narrow window, line for line as
 * the phone app shows it: what the run does, the bar, and the count with the
 * speed under it.
 */
export function CardProgress({ event, speed = 0, waiting }: { event?: RunEvent; speed?: number; waiting: string }) {
  const { lang } = useT()
  const unit = useSpeedUnit()
  const { step, words, share } = useProgressText(event, speed, waiting)
  return (
    <div data-testid="job-progress" className="flex flex-col gap-2 text-subline text-stone-textMuted">
      {step && <p>{step}</p>}
      {event && (
        <div className="flex">
          <Bar share={share} />
        </div>
      )}
      <p className="glim-num">{speed > 0 ? `${words} · ${perSecond(speed, lang, unit)}` : words}</p>
    </div>
  )
}

/** The step a run or a reading is at, how far it is in words, and that share or null while nothing measures it. */
function useProgressText(event: RunEvent | undefined, speed = 0, waiting: string) {
  const { t, lang } = useT()
  const share = shareOf(event ?? {})
  const format = new Intl.NumberFormat(lang)
  const counts = { done: format.format(event?.done ?? 0), total: format.format(event?.total ?? 0) }

  let step = ''
  if (event?.stage) step = t(stageKey(event.stage, event.side))
  else if (event?.phase === 'progress') step = t(stepKey(event.kind, speed > 0))

  let words = event ? t('progress.starting') : waiting
  if (share !== null) words = `${t(event?.guess ? 'progress.about' : 'progress.of', counts)} · ${percent(share, lang)}`
  else if (event?.stage) words = t('progress.found', counts)
  return { step, words, share }
}

function Bar({ share }: { share: number | null }) {
  return (
    <div
      className="glim-meter h-1 min-w-0 flex-1 overflow-hidden rounded-[var(--radius-pill)] bg-stone-surface3"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={share === null ? undefined : 100}
      aria-valuenow={share === null ? undefined : Math.round(share * 100)}
    >
      <div
        className={`h-full bg-accent transition-[width] ${share === null ? 'glim-indeterminate' : ''}`}
        style={{ width: share === null ? '35%' : `${share * 100}%` }}
      />
    </div>
  )
}
