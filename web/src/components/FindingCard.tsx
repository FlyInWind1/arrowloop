import { watchButtonRowFit } from '@glimstone/core'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { FailureText } from './FailureText'
import { Since } from './Since'
import { Badge } from '../lib/glimstone/Badge'
import { Button } from '../lib/glimstone/Button'
import { Card } from '../lib/glimstone/Card'
import { ConfirmWindow } from './ConfirmWindow'
import { InfoBubble } from '../lib/glimstone/InfoBubble'
import { figures, filesHint, leadingAnswer, sentence, type Finding, type Severity } from '../lib/anomalies'
import { api } from '../lib/api'
import { placesOf } from '../lib/entryLabel'
import { errorText } from '../lib/errorText'
import { damagedSaid, type DamagedFile } from '../lib/fileCheck'
import { useT } from '../lib/i18n'
import { openJobCard } from '../lib/jobCards'
import { useOpenJob } from '../lib/openJob'
import { usePlaces } from '../lib/places'
import { useToast } from '../lib/toast'

/** How many of the files a brake counted the card names; the rest are counted. */
const SHOWN_FILES = 10

const BADGE_TONE: Record<Severity, 'fail' | 'warn' | 'neutral'> = {
  critical: 'fail',
  warning: 'warn',
  info: 'neutral',
}

/**
 * One finding with everything it has to say and its answers, as BombVault lays
 * a finding out: how bad it is, the job, what happened, the figures, the files
 * a brake counted, and the way out. Nothing opens over it. A held job is run
 * anyway or taken back, both of which ask first; a note is acknowledged or the
 * job is run. Deletions waiting to be confirmed lead to the preview, where they
 * are ticked.
 *
 * Every card starts at the height of the plainest one, its head, one sentence
 * and its answers, so a list of them reads as one; a card with more to say
 * opens in place.
 */
export function FindingCard({
  finding: f,
  lead = false,
  card = false,
  onJobPage = false,
  onPreview,
  onChanged,
  onAllowed,
}: {
  finding: Finding
  /** The first card on the page, whose answer is the view's one filled button. */
  lead?: boolean
  /** The finding stands on a card of its own rather than on the card of a list. */
  card?: boolean
  /** The card stands on its job's own page, which needs no way to open it. */
  onJobPage?: boolean
  /** Shows the job's preview on the page the card stands on, instead of going to it. */
  onPreview?: () => void
  /** Asks for the findings again once an answer went out. */
  onChanged?: () => void
  /** Called when a held change is let run, so a refusal after it can say so. */
  onAllowed?: (job: string) => void
}) {
  const { t, lang } = useT()
  const push = useToast()
  const openJob = useOpenJob()
  // The question keeps the finding it opened with, since a newer one can
  // arrive behind it.
  const [asking, setAsking] = useState<{ how: 'run' | 'back'; about: Finding } | null>(null)
  // A card on its job's page stands alone and says everything at once.
  const [expanded, setExpanded] = useState(onJobPage)
  const said = useRef<HTMLParagraphElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  // Whether the sentence is cut short, which is more to say on its own.
  const [cut, setCut] = useState(false)
  const places: [string, string] = [t('side.left'), t('side.right')]
  const damaged = f.kind === 'damaged'
  // Every damaged file has to be put right by hand, so all of them are named.
  const paths = damaged ? (f.paths ?? []) : (f.paths ?? []).slice(0, SHOWN_FILES)
  const shown = figures(f, t, lang)
  const failure = f.kind === 'failing' && !!f.detail
  const files = f.open && paths.length > 0
  const { jobs, drives } = usePlaces()
  const [found, setFound] = useState<DamagedFile[]>([])
  const reading = damaged && files && expanded
  useEffect(() => {
    if (!reading) return
    let live = true
    api
      .fileCheck(f.job)
      .then((got) => live && setFound(got.findings))
      .catch(() => live && setFound([]))
    return () => {
      live = false
    }
  }, [reading, f.job, f.seen, f.count])
  const job = jobs.find((j) => j.name === f.job)
  const [left, right] = job ? placesOf(job, drives, t) : []
  const sides: [string, string] = left && right ? [left.name, right.name] : places
  const rows: { path: string; said?: string }[] =
    found.length > 0
      ? found.map((file) => ({ path: file.path, said: damagedSaid(file, t, sides) }))
      : paths.map((path) => ({ path }))
  const unnamed = (f.count ?? 0) - rows.length

  useLayoutEffect(() => {
    const el = said.current
    if (!el || expanded) return
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [expanded, f])
  useEffect(() => {
    toggle.current?.setAttribute('aria-expanded', String(expanded))
  }, [expanded, cut])
  const more = shown.length > 0 || failure || files || cut || expanded

  const answer = ({ how, about }: { how: 'run' | 'back'; about: Finding }) => {
    if (how === 'run') onAllowed?.(f.job)
    api
      .answerAnomaly(f.id, how, about.mark)
      .then(() => push(t('anomaly.started', { job: f.job })))
      .catch((e: Error) => push(errorText(t, e), 'fail'))
      .finally(() => onChanged?.())
  }
  const acknowledge = () =>
    api
      .acknowledgeAnomaly(f.id)
      .then(() => push(t('anomaly.acknowledged')))
      .catch((e: Error) => push(e.message, 'fail'))
      .finally(() => onChanged?.())
  const runNow = () =>
    api
      .run(f.job)
      .then(() => push(t('anomaly.started', { job: f.job })))
      .catch((e: Error) => push(e.message, 'fail'))

  const open = (
    <Button key="open" label={t('anomaly.openJob')} labelKey="anomaly.openJob" onClick={() => openJob(f.job)} />
  )
  let start = null
  let end = [open]
  if (f.open && f.held) {
    const leading = leadingAnswer(f)
    const run = (
      <Button
        key="run"
        label={t('anomaly.run')}
        labelKey="anomaly.run"
        title={t('anomaly.runHint')}
        tone={lead && leading === 'run' ? 'accent' : 'neutral'}
        onClick={() => setAsking({ how: 'run', about: f })}
      />
    )
    const restore = (
      <Button
        key="restore"
        label={t('anomaly.restore')}
        labelKey="anomaly.restore"
        title={t('anomaly.restoreHint')}
        tone={lead && leading === 'restore' ? 'accent' : 'neutral'}
        onClick={() => setAsking({ how: 'back', about: f })}
      />
    )
    // The answer usually meant stands last, where the way forward goes.
    end = leading === 'run' ? [open, restore, run] : [open, run, restore]
  } else if (f.open && (f.kind === 'unusual' || damaged)) {
    // Another run would neither undo an unusual one nor mend a damaged file.
    start = (
      <Button
        label={t('anomaly.acknowledge')}
        labelKey="anomaly.acknowledge"
        title={t('anomaly.acknowledgeHint')}
        onClick={() => void acknowledge()}
      />
    )
    end = [
      <Button
        key="open"
        label={t('anomaly.openJob')}
        labelKey="anomaly.openJob"
        tone={lead ? 'accent' : 'neutral'}
        onClick={() => openJob(f.job)}
      />,
    ]
  } else if (f.open) {
    const tone = lead ? 'accent' : 'neutral'
    start = (
      <Button
        label={t('anomaly.acknowledge')}
        labelKey="anomaly.acknowledge"
        title={t('anomaly.acknowledgeHint')}
        onClick={() => void acknowledge()}
      />
    )
    end = [
      open,
      f.kind === 'waiting' ? (
        <Button
          key="preview"
          label={t('jobs.preview')}
          labelKey="jobs.preview"
          tone={tone}
          onClick={onPreview ?? (() => openJobCard(f.job, 'preview'))}
        />
      ) : (
        <Button
          key="run"
          label={t('jobs.runNow')}
          labelKey="jobs.runNow"
          title={t('jobs.runNowHint')}
          tone={tone}
          onClick={() => void runNow()}
        />
      ),
    ]
  }

  const body = (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {!f.open && f.outcome && <Badge tone="neutral">{t(`anomaly.outcome.${f.outcome}`)}</Badge>}
        <Badge tone={BADGE_TONE[f.severity]}>{t(`anomaly.severity.${f.severity}`)}</Badge>
        <span className="min-w-0 text-section font-semibold text-stone-text [overflow-wrap:anywhere]">{f.job}</span>
        <span className="text-subline text-stone-textSub">{t(`anomaly.kind.${f.kind}`)}</span>
        {f.open && f.held && (
          <span className="inline-flex items-center gap-1">
            <Badge tone="warn">{t('status.held')}</Badge>
            <InfoBubble tip={t('anomaly.heldHint')} />
          </span>
        )}
        <span className="ms-auto shrink-0 text-subline text-stone-textMuted">
          {t(f.open ? 'anomaly.sinceLabel' : 'anomaly.closedLabel')} <Since when={!f.open && f.closed ? f.closed : f.since} />
        </span>
      </div>

      {/* One line where there is room for the card to keep its height, two
          on a phone, where a single line would say too little. */}
      <p
        ref={said}
        className={`text-body text-stone-text [overflow-wrap:anywhere] ${expanded ? '' : 'line-clamp-1 max-sm:line-clamp-2 max-sm:min-h-[2lh]'}`}
      >
        {sentence(f, t, places, lang)}
      </p>

      {expanded && (
        <div className="flex flex-col gap-2">
          {shown.length > 0 && (
            <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-subline">
              {shown.map(([term, value]) => (
                <div key={term} className="inline-flex items-baseline gap-1.5">
                  <dt className="text-stone-textSub">{term}</dt>
                  <dd className="glim-num font-medium text-stone-text">{value}</dd>
                </div>
              ))}
            </dl>
          )}

          {/* What the last failure was about, which names the cause. */}
          {failure && f.detail && <FailureText raw={f.detail} failure={f.failure} className="text-stone-text" />}

          {files && (
            <section className="flex flex-col gap-1">
              <div className="glim-eyebrow flex items-center gap-1.5">
                <h3>{t('anomaly.files')}</h3>
                <InfoBubble tip={t(filesHint(f))} />
              </div>
              <ul className={`flex flex-col ${damaged ? 'max-h-96 gap-2 overflow-y-auto' : 'gap-0.5'}`}>
                {rows.map(({ path, said }) => (
                  <li key={`${path} ${said}`} className="text-subline [overflow-wrap:anywhere]">
                    <bdi dir="ltr" className="font-mono text-stone-text">
                      {path}
                    </bdi>
                    {said && <span className="block text-stone-textSub">{said}</span>}
                  </li>
                ))}
                {unnamed > 0 && <li className="text-subline text-stone-textMuted">{t('anomaly.filesMore', { count: unnamed })}</li>}
              </ul>
            </section>
          )}
        </div>
      )}

      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-2">
          {start}
          {more && (
            <Button
              ref={toggle}
              label={t(expanded ? 'anomaly.showLess' : 'anomaly.showMore')}
              labelKey={expanded ? 'anomaly.showLess' : 'anomaly.showMore'}
              onClick={() => setExpanded((was) => !was)}
            />
          )}
        </span>
        <span ref={watchButtonRowFit} className="glim-button-row gap-2">
          {onJobPage ? end.filter((button) => button.key !== 'open') : end}
        </span>
      </div>

      {asking && (
        <ConfirmWindow
          title={t(asking.how === 'run' ? 'anomaly.runAsk' : 'anomaly.restoreAsk', { job: f.job })}
          message={
            asking.how === 'run'
              ? sentence(asking.about, t, places, lang) + ' ' + t('anomaly.runHint')
              : asking.about.kind === 'empty'
                ? t('anomaly.restoreEmpty', { place: places[asking.about.side === 'right' ? 1 : 0] }) + ' ' + t('anomaly.restoreHint')
                : t('anomaly.restoreHint')
          }
          confirmLabel={t(asking.how === 'run' ? 'anomaly.run' : 'anomaly.restore')}
          confirmLabelKey={asking.how === 'run' ? 'anomaly.run' : 'anomaly.restore'}
          cancelLabel={t('confirm.cancel')}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            answer(asking)
            setAsking(null)
          }}
        />
      )}
    </>
  )

  const column = 'flex min-w-0 flex-col gap-2'
  if (!card) {
    return (
      <li id={`finding-${f.id}`} className={`${column} scroll-mt-10`}>
        {body}
      </li>
    )
  }
  return (
    <li id={`finding-${f.id}`} className="min-w-0 scroll-mt-10">
      <Card hueIndex={0}>
        <div className={column}>{body}</div>
      </Card>
    </li>
  )
}
