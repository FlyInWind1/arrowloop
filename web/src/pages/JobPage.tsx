import { watchButtonRowFit } from '@glimstone/core'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { CheckPanel } from '../components/CheckPanel'
import { DirectionGlyph, DirectionMark } from '../components/Direction'
import { DupesPanel } from '../components/DupesPanel'
import { FailureText } from '../components/FailureText'
import { FindingCard } from '../components/FindingCard'
import { HeadIcon } from '../components/HeadIcon'
import { IconAction } from '../components/IconAction'
import { IconBack, IconPreview } from '../components/glyphs'
import { JobEditor, RemoveJobDialog, StartOverDialog, useConfigErrors } from '../components/JobEditor'
import { JobProgress } from '../components/JobProgress'
import { HeldBadge, JobStatusLine } from '../components/JobStatusLine'
import { ColumnScroll, ListHead, ListSearch, type Head } from '../components/ListHead'
import { Menu } from '../components/Menu'
import { NewestRunSheet, RunSheet } from '../components/RunSheet'
import { Empty, Rows, Stack } from '../components/Shell'
import { TOUCH_KINDS, TouchKindChoice, type TouchKind } from '../components/TouchKinds'
import { TouchRow, touchKey } from '../components/TouchRow'
import { Badge } from '../lib/glimstone/Badge'
import { Button } from '../lib/glimstone/Button'
import { Card } from '../lib/glimstone/Card'
import { unreachedLine } from '../lib/outOfReach'
import { amount, type JobLearning } from '../lib/anomalies'
import { useAnomaliesOn } from '../lib/anomalyModule'
import { api, type Job, type Run, type RunEvent, type Touch } from '../lib/api'
import { describeCadence, readCadence } from '../lib/cadence'
import { dayTimeWithin } from '../lib/dayTime'
import { sideName } from '../lib/entryLabel'
import { useGoTo } from '../lib/goTo'
import { useT } from '../lib/i18n'
import { own } from '../lib/own'
import { jobStatus } from '../lib/jobList'
import { jobMenu } from '../lib/jobMenu'
import { useLive } from '../lib/live'
import { useLiveTick } from '../lib/liveTick'
import { useNarrow } from '../lib/narrow'
import { usePlaces } from '../lib/places'
import { sameRun } from '../lib/sameRun'
import { JOB_CARDS, readJobCard, type JobPageCard } from '../lib/jobCards'
import { navigate, startAsked, useLocation } from '../lib/router'
import { useStartStop } from '../lib/startStop'
import { useJobConfig } from './Editor'
import { PreviewPlan } from './Preview'
import { FILE_COLUMNS, RUN_FIGURES, RunRow, runFigureHeads, STATE_COLUMN, TOOK_COLUMN } from './History'
import { useColumns, type ColumnDef } from '../lib/columns'

/** A job's own file log has no job column. */
const JOB_FILE_COLUMNS = FILE_COLUMNS.filter((c) => c.id !== 'job')
// The first cell of a job's own run holds its time, since the job is known.
const JOB_RUN_COLUMNS: ColumnDef[] = [
  { id: 'job' },
  STATE_COLUMN,
  TOOK_COLUMN,
  ...RUN_FIGURES,
]

/** How long a card a link asked for is kept in view while the page fills in. */
const HOLD_CARD_MS = 1500

/**
 * One job's own page: a flat header with its name, one line of state, its
 * status and its actions, and under it a card for each thing that can be done
 * with or learnt about the job. Nothing on it folds out.
 */
export function JobPage({ name }: { name: string }) {
  const { t } = useT()
  const goTo = useGoTo()
  const live = useLive()
  const anomalies = useAnomaliesOn()
  const config = useJobConfig(live.onSaved)
  useConfigErrors(config)
  const [editing, setEditing] = useState<{ at: number; added: boolean } | null>(null)
  const [removing, setRemoving] = useState(false)
  const [startingOver, setStartingOver] = useState(false)
  const [logOpen, setLogOpen] = useState(false)
  // A job saved under a new name, which the engine lists a moment after the file has it.
  const [renamed, setRenamed] = useState<string | null>(null)
  const [asked, ask] = useCardAsked(live.jobs.some((j) => j.name === name))

  const job = live.jobs.find((j) => j.name === name)
  const at = config.jobs?.findIndex((j) => j.name === name) ?? -1
  const findings = live.findings.filter((f) => f.job === name)
  const held = findings.find((f) => f.held)
  const notes = findings.filter((f) => !f.held)
  const toAnswer = [held ?? findings.find((f) => f.kind === 'waiting'), findings.find((f) => f.kind === 'damaged')].filter((f) => f !== undefined)

  if (!job) {
    return (
      <Card title={name} hueIndex={0}>
        {live.jobs.length === 0 || renamed === name ? <Empty>{t('history.working')}</Empty> : <Empty art="jobs">{t('job.missing')}</Empty>}
      </Card>
    )
  }

  const status = jobStatus(job, { held: !!held, conflict: live.conflicted.includes(name), notes: notes.length > 0 })

  return (
    <Stack>
      <JobHead
        job={job}
        status={status}
        notes={anomalies === false ? 0 : notes.length}
        heldFinding={held?.id}
        noteFinding={notes[0]?.id}
        actions={
          <>
            {/* The editor opens from More, so the dots for changes in it wait there. */}
            <span data-new-way="edit-job" data-new="job-page-more" className="flex">
              <Menu
                label={t('list.more')}
                labelKey="list.more"
                size="key"
                glyphOnly
                items={[
                  ...(at === -1
                    ? []
                    : [
                        {
                          label: job.disabled ? t('jobs.resume') : t('jobs.pause'),
                          labelKey: job.disabled ? ('jobs.resume' as const) : ('jobs.pause' as const),
                          tip: job.disabled && job.running ? t('jobs.resumeRunningHint') : undefined,
                          disabled: config.busy,
                          onSelect: () => void config.setDisabled(job.name, !job.disabled),
                        },
                      ]),
                  ...jobMenu(t, {
                    edit: at === -1 ? undefined : () => setEditing({ at, added: false }),
                    duplicate: at === -1 ? undefined : () => setEditing({ at: config.duplicate(at), added: true }),
                    log: job.running || job.recent.length > 0 ? () => setLogOpen(true) : undefined,
                    preview: () => ask('preview'),
                    check: () => ask('check'),
                    dupes: () => ask('dupes'),
                    trash: () => goTo({ tab: 'trash', job: name }),
                    startOver: job.running ? undefined : () => setStartingOver(true),
                    remove: at === -1 ? undefined : () => setRemoving(true),
                  }),
                ]}
              />
            </span>
            {/* What the page is for, so it is its one filled button, the way
                forward at the end of the row. */}
            <StartStop job={job} />
          </>
        }
      />

      {/* Without the Anomalies page a held run, waiting deletions and damaged files are answered here. */}
      {anomalies === false &&
        toAnswer.map((f) => (
          <Card key={f.id} title={t(f.held ? 'job.heldCard' : `anomaly.kind.${f.kind}`)} hueIndex={6}>
            <ul className="flex flex-col">
              <FindingCard finding={f} onJobPage onPreview={() => ask('preview')} onChanged={live.onSaved} />
            </ul>
          </Card>
        ))}
      <RunsCard job={job} event={own(live.progress, name)} speed={own(live.speeds, name)} />
      <FilesCard job={job} />
      {/* A card asked for again starts afresh, as its button would. */}
      <section id={JOB_CARDS.preview} tabIndex={-1} data-new="preview-progress" className="outline-none">
        <PreviewCard key={asked.times.preview} job={name} start={asked.start && asked.card === 'preview'} onDone={live.onSaved} />
      </section>
      <section id={JOB_CARDS.check} tabIndex={-1} className="outline-none">
        <Card title={t('job.checkCard')} hueIndex={3}>
          <CheckPanel key={asked.times.check} job={name} start={asked.start && asked.card === 'check'} monthly={job.check} />
        </Card>
      </section>
      <section id={JOB_CARDS.dupes} tabIndex={-1} className="outline-none">
        <Card title={t('job.dupesCard')} hueIndex={4}>
          <DupesPanel job={name} />
        </Card>
      </section>
      {anomalies !== false && <UsualCard job={name} lastRun={job.recent[0]?.ID} />}

      {editing && config.jobs?.[editing.at] && (
        <JobEditor
          config={config}
          at={editing.at}
          added={editing.added}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            // The page's address is the job's name, so a rename moves it.
            if (editing.added || saved === name) return
            setRenamed(saved)
            navigate(`/jobs/${encodeURIComponent(saved)}`, { replace: true })
          }}
        />
      )}

      {removing && at !== -1 && (
        <RemoveJobDialog
          config={config}
          at={at}
          onClose={() => setRemoving(false)}
          onRemoved={() => goTo({ tab: 'jobs', job: '' })}
        />
      )}

      {startingOver && <StartOverDialog job={name} onClose={() => setStartingOver(false)} />}

      {logOpen && <NewestRunSheet job={name} onClose={() => setLogOpen(false)} />}
    </Stack>
  )
}

function StartStop({ job }: { job: Job }) {
  const startStop = useStartStop(job)
  return (
    <IconAction
      title={startStop.label}
      labelKey={startStop.labelKey}
      hint={startStop.hint}
      tone="accent"
      size="key"
      disabled={startStop.disabled}
      onClick={startStop.press}
    />
  )
}

type CardAsked = { card: JobPageCard | null; start: boolean; times: Record<JobPageCard, number> }

/**
 * The card somebody asked for, by a link from the jobs page with `?card=` or
 * from More, scrolled into view with its first control focused once the job
 * is there, or the card itself while its work keeps the controls disabled.
 * Its work starts by itself only where the app sent somebody here: an address
 * can come from anywhere, and reading a job may start its VPN or wake a drive.
 * The address is then put back, so a reload does not start the work again.
 * `times` counts the asks per card, so a card asked for again can start
 * over.
 *
 * The cards above are still loading and arriving with their entrance, which
 * keeps the browser from holding the scroll position, so the card is held in
 * view for a moment, until somebody scrolls or presses anything first.
 */
function useCardAsked(ready: boolean): [CardAsked, (card: JobPageCard) => void] {
  const { pathname, search } = useLocation()
  const [asked, setAsked] = useState<CardAsked>(() => ({
    card: readJobCard(search.get('card')),
    start: startAsked(),
    times: { preview: 0, check: 0, dupes: 0 },
  }))

  useEffect(() => {
    const { card } = asked
    if (!card || !ready) return
    navigate(pathname, { replace: true })
    const el = document.getElementById(JOB_CARDS[card])
    if (!el) return
    const control = el.querySelector<HTMLElement>('button:not(:disabled)') ?? el
    control.focus({ preventScroll: true })

    const until = performance.now() + HOLD_CARD_MS
    let frame = 0
    const hold = () => {
      el.scrollIntoView({ block: 'start' })
      if (performance.now() < until) frame = requestAnimationFrame(hold)
    }
    const stop = () => cancelAnimationFrame(frame)
    const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
    for (const input of inputs) window.addEventListener(input, stop, { capture: true, once: true })
    hold()
    return () => {
      stop()
      for (const input of inputs) window.removeEventListener(input, stop, { capture: true })
    }
  }, [asked, ready, pathname])

  const ask = (card: JobPageCard) => setAsked((was) => ({ card, start: true, times: { ...was.times, [card]: was.times[card] + 1 } }))
  return [asked, ask]
}

/**
 * The page's head, standing on the page with no card around it: the tile of
 * the job's direction, its name, one line on what it joins and when it runs,
 * its status and its actions. `mark` stands beside the name, and Back leads to
 * the jobs unless `onBack` says otherwise.
 */
export function JobHead({
  job,
  status,
  notes = 0,
  heldFinding,
  noteFinding,
  actions,
  mark,
  onBack,
}: {
  job: Job
  status: ReturnType<typeof jobStatus>
  notes?: number
  heldFinding?: string
  noteFinding?: string
  actions: ReactNode
  mark?: ReactNode
  onBack?: () => void
}) {
  const { t, locale } = useT()
  const goTo = useGoTo()
  const { drives } = usePlaces()
  const narrow = useNarrow()
  const back = onBack ?? (() => goTo({ tab: 'jobs', job: '' }))
  const when = (at: string) => dayTimeWithin(at, locale, (p) => t('list.when', p))

  return (
    <div data-new="job-page" className="al-key-row flex flex-wrap items-center gap-x-4 gap-y-3">
      <span className="flex shrink-0 items-center gap-2">
        {/* The jobs page rather than history.back(), which leaves the app when
            the page was opened from a bookmark. */}
        {narrow ? (
          <HeadIcon label={t('preview.back')} onClick={back}>
            <IconBack />
          </HeadIcon>
        ) : (
          <IconAction
            title={t('preview.back')}
            labelKey="preview.back"
            size="key"
            className="glim-glyph-only flex-none"
            onClick={back}
          >
            <IconBack />
          </IconAction>
        )}
        <span className="glim-row-glyph flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-pill)] [&_svg]:h-5 [&_svg]:w-5">
          <DirectionGlyph direction={job.direction} />
        </span>
      </span>
      <div className="flex min-w-0 flex-1 basis-[28rem] flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h1 className="min-w-0 text-status font-semibold text-stone-text [overflow-wrap:anywhere]">{job.name}</h1>
          {mark}
          {/* A count leads to what it counts. */}
          {notes > 0 && (
            <button type="button" onClick={() => goTo({ tab: 'anomalies', job: job.name })}>
              <Badge tone="warn">{t('job.notes', { count: notes })}</Badge>
            </button>
          )}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-subline text-stone-textSub">
          {/* Left and right keep their places in every language, so the
              arrow between them points the way its name says. */}
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 [direction:ltr]">
            <span className="min-w-0 [overflow-wrap:anywhere] rtl:[direction:rtl]">{sideName(job.left, drives)}</span>
            <DirectionMark direction={job.direction} />
            <span className="min-w-0 [overflow-wrap:anywhere] rtl:[direction:rtl]">{sideName(job.right, drives)}</span>
          </span>
          <span>{t('jobs.runs', { cadence: describeCadence(readCadence(job.schedule ?? '', !!job.watch), t) })}</span>
          {job.nextRun && !job.disabled && <span>{t('jobs.fact.next', { when: when(job.nextRun) })}</span>}
          <HeldBadge job={job} />
          {job.minAgeDays ? <span>{t('jobs.fact.minAge', { days: job.minAgeDays })}</span> : null}
        </span>
      </div>
      <span className="flex shrink-0 items-center">
        <JobStatusLine job={job} status={status} heldFinding={heldFinding} noteFinding={noteFinding} />
      </span>
      <span ref={watchButtonRowFit} className="glim-button-row max-w-full gap-2">{actions}</span>
    </div>
  )
}

/**
 * What a run of the job usually does, once enough runs were learned from to
 * say. Asked again after each run, which is what moves the ranges.
 */
function UsualCard({ job, lastRun }: { job: string; lastRun?: number }) {
  const { t, lang } = useT()
  const [learned, setLearned] = useState<JobLearning | null>(null)

  useEffect(() => {
    let live = true
    api
      .learning()
      .then((all) => live && setLearned(all.find((l) => l.job === job) ?? null))
      .catch(() => live && setLearned(null))
    return () => {
      live = false
    }
  }, [job, lastRun])

  if (!learned?.usual?.length) return null
  return (
    <Card title={t('job.usual')} hint={t('job.usualHint')} hueIndex={6}>
      <ul className="flex flex-col gap-1 text-body text-stone-text">
        {learned.usual.map((u) => (
          <li key={u.figure} className="glim-num">
            {t(`job.usual.${u.figure}`, { low: amount(u.figure, u.low, t, lang), high: amount(u.figure, u.high, t, lang) })}
          </li>
        ))}
      </ul>
    </Card>
  )
}

/**
 * The job's runs, newest first, with what a running one is doing right now
 * or why the last one failed.
 */
function RunsCard({ job, event, speed }: { job: Job; event?: RunEvent; speed?: number }) {
  const { t } = useT()
  const tick = useLiveTick(job.running)
  const [runs, setRuns] = useState<Run[] | null>(null)
  const [limit, setLimit] = useState(20)
  const [open, setOpen] = useState<Run | null>(null)
  const columns = useColumns('job-runs', JOB_RUN_COLUMNS)

  useEffect(() => {
    let live = true
    api
      .history(job.name, 'all', limit, '', '', true)
      .then((got) => live && setRuns(got))
      .catch(() => live && setRuns([]))
    return () => {
      live = false
    }
  }, [job.name, limit, tick, job.recent[0]?.ID])

  const shown = open ? (sameRun(runs ?? [], open) ?? open) : null
  const last = job.recent[0]

  return (
    <Card title={t('job.runs')} hueIndex={0}>
      {job.running && (
        <JobProgress event={event} speed={speed} waiting={t(job.queued ? 'progress.queued' : 'progress.opening')} />
      )}
      {!job.running && last && last.Err !== '' && (
        <FailureText
          raw={last.Err}
          failure={last.Failure}
          said={unreachedLine(last, job.left, job.right, t)}
          className="rounded-control bg-statusFailBg px-3 py-2.5 text-statusFail"
        />
      )}
      {runs === null ? (
        <Empty>{t('history.working')}</Empty>
      ) : runs.length === 0 ? (
        <Empty art="history">{t('jobs.historyEmpty')}</Empty>
      ) : (
        <div
          ref={(el) => {
            columns.host.current = el
          }}
          style={columns.style}
          className="flex flex-col gap-2"
        >
          <ColumnScroll>
            <ListHead
              heads={[
                { id: 'job', label: t('list.head.when'), className: 'min-w-0 flex-1' },
                { id: 'state', label: t('list.head.state'), className: 'shrink-0' },
                { id: 'took', label: t('overview.duration'), className: 'shrink-0' },
                ...runFigureHeads(t),
              ]}
              columns={columns}
            />
            {/* -mx-2 lets a row's hover reach past the head, so the list is that much wider. */}
            <Rows className="-mx-2 flex flex-col md:min-w-[calc(var(--list-min)+1rem)]">
              {runs.map((r) => (
                <RunRow key={`${r.Started}`} run={r} withJob={false} columns={columns} onOpen={() => setOpen(r)} />
              ))}
            </Rows>
          </ColumnScroll>
        </div>
      )}
      {runs !== null && runs.length >= limit && (
        <div className="flex justify-center">
          <Button label={t('job.moreRuns')} labelKey="job.moreRuns" onClick={() => setLimit((n) => n * 2)} />
        </div>
      )}
      {shown && <RunSheet run={shown} onClose={() => setOpen(null)} />}
    </Card>
  )
}

/**
 * What the job has done to individual files, newest first. While the job runs
 * it asks again every second, and the engine answers with the running run's
 * lines among the stored ones. The head filters by kind and typing searches,
 * as in History; the log's own order stands, so no head sorts.
 */
function FilesCard({ job }: { job: Job }) {
  const { t } = useT()
  const tick = useLiveTick(job.running)
  const [touches, setTouches] = useState<Touch[] | null>(null)
  // The job known to have files, which is when there is something to filter and search.
  const [filled, setFilled] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [limit, setLimit] = useState(60)
  const [kind, setKind] = useState<TouchKind>('all')
  // The box answers every keystroke; the engine only gets the settled query.
  const [typed, setTyped] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 250)
    return () => clearTimeout(timer)
  }, [typed])
  const area = useRef<HTMLDivElement>(null)
  const columns = useColumns('job-files', JOB_FILE_COLUMNS)

  // A new question starts again at one screenful.
  useEffect(() => setLimit(60), [query, kind])

  useEffect(() => {
    let live = true
    api
      .log(job.name, TOUCH_KINDS[kind], query, limit)
      .then((got) => {
        if (!live) return
        setError(null)
        setTouches(got)
        if (got.length > 0) setFilled(job.name)
      })
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [job.name, kind, query, limit, tick])

  const heads: Head[] = [
    {
      id: 'what',
      label: t('history.filterKind'),
      className: 'w-[35rem] shrink-0 max-md:w-72 max-sm:w-auto',
      filter: { active: kind !== 'all', panel: <TouchKindChoice value={kind} onChange={setKind} /> },
    },
    { id: 'when', label: t('list.head.when'), className: 'w-40 shrink-0 max-sm:hidden' },
    { id: 'size', label: t('list.head.size'), className: 'w-14 shrink-0 max-sm:hidden' },
    { id: 'path', label: t('list.head.path'), className: 'min-w-0 flex-1 max-sm:hidden' },
  ]
  return (
    <Card title={t('job.files')} hueIndex={1}>
      <div
        ref={(el) => {
          area.current = el
          columns.host.current = el
        }}
        tabIndex={-1}
        style={columns.style}
        className="relative flex flex-col gap-2 outline-none"
      >
        {filled === job.name && <ListSearch value={typed} onChange={setTyped} placeholder={t('history.pathHint')} area={area} />}
        <ColumnScroll>
          {filled === job.name && <ListHead heads={heads} page="job-files" search columns={columns} />}
          {error ? (
            <p className="text-subline text-statusFail">{error}</p>
          ) : !touches ? (
            <Empty>{t('jobs.historyLoading')}</Empty>
          ) : touches.length === 0 ? (
            <Empty art="history">{query ? t('jobs.historyNoMatch', { q: query }) : t('jobs.historyEmpty')}</Empty>
          ) : (
            // Loads more near the bottom; 40px rather than the exact end, which a
            // trackpad stops a pixel or two short of.
            <ul
              className="flex max-h-96 flex-col overflow-y-auto md:min-w-(--list-min)"
              onScroll={(e) => {
                const el = e.currentTarget
                if (el.scrollHeight - el.scrollTop - el.clientHeight > 40) return
                // A list shorter than the limit is the whole list.
                if (touches.length >= limit) setLimit((n) => n * 2)
              }}
            >
              {touches.map((e) => (
                <TouchRow key={touchKey(e)} touch={e} columns={columns} />
              ))}
            </ul>
          )}
        </ColumnScroll>
      </div>
    </Card>
  )
}

/**
 * What a run would do, worked out on request and shown in its card with the
 * rows to leave out. `start` works it out at once, for somebody who
 * asked for the preview elsewhere.
 */
function PreviewCard({ job, start, onDone }: { job: string; start: boolean; onDone: () => void }) {
  const { t } = useT()
  const [open, setOpen] = useState(start)
  return (
    <Card title={t('jobs.preview')} hint={t('job.previewHint')} hueIndex={2}>
      {open ? (
        <PreviewPlan
          job={job}
          onDone={() => {
            setOpen(false)
            onDone()
          }}
        />
      ) : (
        <div className="flex justify-end">
          <Button
            data-new-way="job-preview"
            label={t('job.previewStart')}
            labelKey="job.previewStart"
            glyph={<IconPreview />}
            onClick={() => setOpen(true)}
          />
        </div>
      )}
    </Card>
  )
}
