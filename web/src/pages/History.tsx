import { useEffect, useMemo, useRef, useState } from 'react'

import { Empty, Rows } from '../components/Shell'
import { Day, Field } from '../components/Field'
import { IconExpand } from '../components/glyphs'
import { IconAction } from '../components/IconAction'
import { ColumnScroll, FilterChoice, ListHead, ListSearch, Narrowed, type Head, type ListSort } from '../components/ListHead'
import { RunSheet } from '../components/RunSheet'
import { TOUCH_KINDS, TouchKindChoice, touchKindLabel, type TouchKind } from '../components/TouchKinds'
import { TouchRow, touchKey } from '../components/TouchRow'
import { ViewSwitch, type LogView } from '../components/ViewSwitch'
import { Badge } from '../lib/glimstone/Badge'
import { Card } from '../lib/glimstone/Card'
import { api, type HistoryShow, type HistoryStats, type Job, type Run, type Touch } from '../lib/api'
import { bytes } from '../lib/bytes'
import { capitalized } from '../lib/capitalized'
import { dayTime } from '../lib/dayTime'
import { failureLine } from '../lib/failure'
import { useT, type TranslationKey, type Translate } from '../lib/i18n'
import { useLiveTick } from '../lib/liveTick'
import { useRemembered } from '../lib/remember'
import { navigate } from '../lib/router'
import { SEVERITIES, findingOrder, type Finding, type Severity } from '../lib/anomalies'
import { matchesQuery } from '../lib/fold'
import { runLength } from '../lib/runLength'
import { FindingCard } from '../components/FindingCard'
import { useColumns, type ColumnDef, type Columns } from '../lib/columns'
import { jobNamesInOrder } from '../lib/jobOrder'

// Not arrowloop.history.view, which most browsers had left on the files, so
// everyone starts on the runs once (#249).
const VIEW_KEY = 'arrowloop.history.lastView'
const isLogView = (v: unknown): v is LogView => v === 'files' || v === 'runs' || v === 'findings'

/** Opens History on one view, for a way there that leads to the runs or to the findings closed lately. */
export function openHistory(view: LogView) {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(view))
  } catch {
    // Without storage History opens on its usual view.
  }
  navigate('/history')
}

const SEVERITY_LABEL: Record<Severity, TranslationKey> = {
  critical: 'anomaly.severity.critical',
  warning: 'anomaly.severity.warning',
  info: 'anomaly.severity.info',
}

/** The file log's columns at their built-in widths; the path takes the rest. */
export const FILE_COLUMNS: ColumnDef[] = [
  { id: 'what', width: 560, min: 200 },
  { id: 'when', width: 128, min: 96 },
  { id: 'job', width: 128, min: 64 },
  { id: 'size', width: 56, min: 48 },
  { id: 'path' },
]
/**
 * What a run did, one column per figure, for History's runs and a job's own.
 * The widths fit the heads in most languages; a longer one is cut and its
 * column can be widened.
 */
export const RUN_FIGURES: ColumnDef[] = [
  { id: 'copied', width: 64, min: 40 },
  { id: 'moved', width: 64, min: 40 },
  { id: 'removed', width: 64, min: 40 },
  { id: 'left', width: 88, min: 48 },
  { id: 'conflicts', width: 64, min: 40 },
  { id: 'bytes', width: 80, min: 48 },
]
/** State holds one badge, Running, Failed or Stopped, at most. */
export const STATE_COLUMN: ColumnDef = { id: 'state', width: 112, min: 72 }
export const TOOK_COLUMN: ColumnDef = { id: 'took', width: 72, min: 48 }

/** The heads over RUN_FIGURES. The columns stay off narrow screens, where a row wraps. */
export function runFigureHeads(t: ReturnType<typeof useT>['t']): Head[] {
  const at = 'shrink-0 max-md:hidden'
  return [
    { id: 'copied', label: t('history.fig.copied'), className: at },
    { id: 'moved', label: t('history.fig.moved'), className: at },
    { id: 'removed', label: t('list.head.removed'), className: at },
    { id: 'left', label: t('history.fig.left'), className: at },
    { id: 'conflicts', label: t('history.fig.conflicts'), className: at },
    { id: 'bytes', label: t('history.fig.bytes'), className: at },
  ]
}

const SHOW_LABEL: Record<HistoryShow, TranslationKey> = {
  all: 'history.showAll',
  changed: 'history.showChanged',
  failed: 'history.showFailed',
}

/**
 * The History page: what the engine did, as the files it touched or as its
 * runs, behind one selector in one card. What narrows the list stands at the
 * end of the selector's row; the list filters and searches from its own head,
 * and a run opens in a window. Both views keep the log's own order, newest
 * first, which the engine hands out a screenful at a time, so no head sorts.
 *
 * It fetches its own runs rather than filtering the shell's copy, which stays
 * unfiltered for the job list. Filters go to the server, since a job watching
 * a folder writes a run a minute and would push a daily job out of any fixed
 * window. While any job runs, both views ask again every second, and a running
 * run is listed with what it has done so far.
 */
export function History({
  runs,
  jobs,
  closed,
  onFindingChanged,
}: {
  /** The shell's own unfiltered copy, used until this page's first answer lands. */
  runs: Run[]
  /** The job names to offer, including jobs with no runs yet. */
  jobs: Job[]
  /** The findings closed in the last thirty days, or null while Anomalies is switched off. */
  closed: Finding[] | null
  onFindingChanged: () => void
}) {
  const { t } = useT()
  // Runs first: whether a job went through comes before which files it touched.
  const [stored, setView] = useRemembered<LogView>(VIEW_KEY, 'runs', isLogView)
  const view = stored === 'findings' && !closed ? 'runs' : stored
  const [level, setLevel] = useState<Severity | ''>('')
  const [order, setOrder] = useState<ListSort>({ by: 'since', dir: 'desc' })
  const tick = useLiveTick(jobs.some((j) => j.running))
  const [job, setJob] = useState('')
  const [kind, setKind] = useState<TouchKind>('all')
  const [show, setShow] = useState<HistoryShow>('all')
  // Two calendar days bounding the runs; blank means open-ended.
  const [since, setSince] = useState('')
  const [until, setUntil] = useState('')
  // The box answers every keystroke; the engine only gets the settled query.
  const [typed, setTyped] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 250)
    return () => clearTimeout(timer)
  }, [typed])
  const area = useRef<HTMLDivElement>(null)
  const fileColumns = useColumns('history-files', FILE_COLUMNS)

  // Configuration and log joined: a renamed or deleted job still has runs, and
  // a job that never ran has none.
  const names = useMemo(() => {
    const order = jobs.map((j) => j.name)
    return jobNamesInOrder([...order, ...runs.map((r) => r.Job)], order)
  }, [jobs, runs])

  const files = view === 'files'
  const findings = view === 'findings'
  const runsView = view === 'runs'
  const narrowing = [
    ...(job ? [t('list.onlyJob', { job })] : []),
    ...(files && kind !== 'all' ? [touchKindLabel(t, kind)] : []),
    ...(runsView && show !== 'all' ? [t(SHOW_LABEL[show])] : []),
    ...(runsView && since ? [`${t('history.since')} ${since}`] : []),
    ...(runsView && until ? [`${t('history.until')} ${until}`] : []),
    ...(findings && level ? [t(SEVERITY_LABEL[level])] : []),
    ...(typed.trim() ? [t('list.searched', { q: typed.trim() })] : []),
  ]
  function showAll() {
    setJob('')
    setKind('all')
    setShow('all')
    setSince('')
    setUntil('')
    setLevel('')
    setTyped('')
  }

  const jobFilter = {
    active: job !== '',
    panel: (
      <FilterChoice
        label={t('history.filterJob')}
        value={job}
        onChange={setJob}
        options={[{ value: '', label: t('history.allJobs') }, ...names.map((n) => ({ value: n, label: n }))]}
      />
    ),
  }
  const findingHeads: Head[] = [
    {
      id: 'severity',
      label: t('list.head.severity'),
      sorts: true,
      filter: {
        active: level !== '',
        panel: (
          <FilterChoice<Severity | ''>
            label={t('list.head.severity')}
            value={level}
            onChange={setLevel}
            options={[
              { value: '', label: t('anomalies.all') },
              ...SEVERITIES.map((sv) => ({ value: sv, label: t(SEVERITY_LABEL[sv]) })),
            ]}
          />
        ),
      },
    },
    { id: 'job', label: t('history.filterJob'), sorts: true, filter: jobFilter },
    { id: 'since', label: t('anomaly.closedLabel'), sorts: true },
  ]
  const heads: Head[] = findings
    ? findingHeads
    : files
    ? [
        {
          id: 'what',
          label: t('history.filterKind'),
          className: 'w-[35rem] shrink-0 max-md:w-72 max-sm:w-auto',
          filter: { active: kind !== 'all', panel: <TouchKindChoice value={kind} onChange={setKind} /> },
        },
        { id: 'when', label: t('list.head.when'), className: 'w-40 shrink-0 max-sm:hidden' },
        { id: 'job', label: t('history.filterJob'), className: 'w-32 shrink-0 max-md:hidden', filter: jobFilter },
        { id: 'size', label: t('list.head.size'), className: 'w-14 shrink-0 max-sm:hidden' },
        { id: 'path', label: t('list.head.path'), className: 'min-w-0 flex-1 max-sm:hidden' },
      ]
    : [
        { id: 'job', label: t('history.filterJob'), className: 'min-w-0 flex-1', filter: jobFilter },
        {
          id: 'state',
          label: t('list.head.state'),
          className: 'shrink-0',
          filter: {
            active: show !== 'all',
            panel: (
              <FilterChoice<HistoryShow>
                label={t('history.filterShow')}
                value={show}
                onChange={setShow}
                options={(['all', 'changed', 'failed'] as const).map((value) => ({ value, label: t(SHOW_LABEL[value]) }))}
              />
            ),
          },
        },
        {
          id: 'when',
          label: t('list.head.when'),
          className: 'shrink-0',
          end: true,
          filter: {
            active: since !== '' || until !== '',
            panel: (
              // Two free days rather than presets, since the day in question
              // is usually the day it went wrong.
              <div className="flex items-end gap-2">
                <Field label={t('history.since')}>
                  {/* A backwards range would look like an empty log. */}
                  <Day value={since} onChange={setSince} label={t('history.since')} max={until || undefined} />
                </Field>
                <Field label={t('history.until')}>
                  <Day value={until} onChange={setUntil} label={t('history.until')} />
                </Field>
                {(since || until) && (
                  <IconAction
                    title={t('history.rangeReset')}
                    labelKey="history.rangeReset"
                    onClick={() => {
                      setSince('')
                      setUntil('')
                    }}
                  />
                )}
              </div>
            ),
          },
        },
      ]

  const bar = (
    <div data-new="list-bar" className="flex flex-wrap items-center gap-2">
      <div data-new="closed-findings" className="min-w-0 flex-1 basis-48 sm:max-w-sm">
        <ViewSwitch value={view} onChange={setView} findings={closed !== null} />
      </div>
      <div className="ms-auto">
        <Narrowed what={narrowing} onClear={showAll} />
      </div>
    </div>
  )
  const hold = (el: HTMLDivElement | null) => {
    area.current = el
    fileColumns.host.current = el
  }
  const search = (
    <ListSearch value={typed} onChange={setTyped} placeholder={files ? t('history.pathHint') : t('history.runSearch')} area={area} />
  )

  // The closed findings stand on cards of their own under the view switch, as
  // the open ones do on Anomalies, so a finding looks the same on both pages.
  if (findings) {
    return (
      <div className="flex flex-col gap-8">
        <Card title={t('history.title')} hueIndex={0}>
          {bar}
        </Card>
        <div ref={hold} tabIndex={-1} data-new="list-heads" className="relative flex flex-col gap-3 outline-none">
          {search}
          <ListHead heads={heads} sort={order} onSort={setOrder} page="history" search className="px-5" />
          <ClosedFindings
            findings={(closed ?? [])
              .filter((f) => (!job || f.job === job) && (!level || f.severity === level))
              .filter((f) => !query || matchesQuery(query, [f.job, f.detail ?? '', ...(f.paths ?? [])]))
              .sort(findingOrder(order))}
            narrowed={narrowing.length > 0}
            onChanged={onFindingChanged}
          />
        </div>
      </div>
    )
  }

  const latest = runs.filter((r) => !job || r.Job === job).reduce<string | undefined>(
    (newest, r) => (!newest || Date.parse(r.Started) > Date.parse(newest) ? r.Started : newest),
    undefined,
  )

  return (
    // The card reaches the bottom of the window however short its list.
    <div className="flex flex-1 flex-col *:flex-1">
      <Card title={t('history.title')} hueIndex={0}>
        {bar}
        {runsView && <RunsBand job={job || undefined} latest={latest} />}
        <div
          ref={hold}
          tabIndex={-1}
          data-new="list-heads"
          style={files ? fileColumns.style : undefined}
          className="relative flex flex-col gap-2 outline-none"
        >
          {search}
          {files ? (
            <ColumnScroll>
              <ListHead heads={heads} page="history" search columns={fileColumns} />
              <Touches job={job} kinds={TOUCH_KINDS[kind]} query={query} tick={tick} columns={fileColumns} />
            </ColumnScroll>
          ) : (
            <>
              {/* The runs keep only the heads that filter, since each day lists its runs in sentences. */}
              <ListHead heads={heads} page="history" search className="px-1" />
              <RunList runs={runs} job={job} show={show} since={since} until={until} query={query} tick={tick} />
            </>
          )}
        </div>
      </Card>
    </div>
  )
}

/** The findings closed in the last thirty days, each on the card Anomalies draws, with how it ended. */
function ClosedFindings({ findings, narrowed, onChanged }: { findings: Finding[]; narrowed: boolean; onChanged: () => void }) {
  const { t } = useT()
  if (findings.length === 0) {
    return (
      <Card hueIndex={0}>
        <Empty art="anomalies">{narrowed ? t('list.noneShown') : t('anomaly.noneClosed')}</Empty>
      </Card>
    )
  }
  return (
    <ul className="flex flex-col gap-4">
      {findings.map((f) => (
        <FindingCard key={f.id} finding={f} card onChanged={onChanged} />
      ))}
    </ul>
  )
}

/**
 * Every file the engine has touched, across jobs. All three filters apply in
 * the database, since the log runs to tens of thousands of rows and only a
 * screenful has arrived.
 */
function Touches({
  job,
  kinds,
  query,
  tick,
  columns,
}: {
  job: string
  kinds: string[]
  query: string
  tick: number
  columns: Columns
}) {
  const { t } = useT()
  const [touches, setTouches] = useState<Touch[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [limit, setLimit] = useState(60)
  const end = useRef<HTMLLIElement | null>(null)

  // A new question starts again at one screenful.
  useEffect(() => setLimit(60), [job, query, kinds.join(',')])

  // The list runs with the page, so the next screenful comes when its end
  // scrolls into view. Only a list that filled the limit can have more.
  const more = touches !== null && touches.length >= limit
  useEffect(() => {
    const el = end.current
    if (!el || !more) return
    const watcher = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setLimit((n) => n * 2)
    })
    watcher.observe(el)
    return () => watcher.disconnect()
  }, [more, touches])

  useEffect(() => {
    let live = true
    api
      .log(job, kinds, query, limit)
      .then((got) => {
        if (!live) return
        setError(null)
        setTouches(got)
      })
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [job, kinds.join(','), query, limit, tick])

  if (error) return <p className="text-subline text-statusFail">{error}</p>
  if (!touches) return <Empty>{t('history.working')}</Empty>
  if (touches.length === 0) return <Empty art="log">{query ? t('jobs.historyNoMatch', { q: query }) : t('history.logEmpty')}</Empty>

  return (
    <Rows className="flex flex-col md:min-w-(--list-min)">
      {touches.map((e) => (
        <TouchRow key={touchKey(e)} touch={e} withJob={!job} columns={columns} />
      ))}
      {more && <li ref={end} aria-hidden className="h-px" />}
    </Rows>
  )
}

/** Which run is open, by job and start as well as by id, since a running run's id changes when it is stored. */
type Opened = { id: number; job: string; started: string }

function RunList({
  runs,
  job,
  show,
  since,
  until,
  query,
  tick,
}: {
  runs: Run[]
  job: string
  show: HistoryShow
  since: string
  until: string
  query: string
  tick: number
}) {
  const { t } = useT()
  const [own, setOwn] = useState<Run[] | null>(null)
  const [loading, setLoading] = useState(false)
  // How many runs to ask for; doubles as the end of the list comes into view.
  const [limit, setLimit] = useState(50)
  const [open, setOpen] = useState<{ at: Opened; run: Run } | null>(null)
  const sentinel = useRef<HTMLDivElement | null>(null)

  useEffect(() => setLimit(50), [job, show, since, until])

  useEffect(() => {
    let live = true
    setLoading(true)
    api
      .history(job || undefined, show, limit, since, until, true)
      .then((got) => live && setOwn(got))
      .catch(() => live && setOwn([]))
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [job, show, limit, since, until, runs, tick])

  const all = own ?? runs
  const needle = query.toLocaleLowerCase()
  const list = needle ? all.filter((r) => r.Job.toLocaleLowerCase().includes(needle) || r.Err.toLocaleLowerCase().includes(needle)) : all

  // Re-armed whenever the list changes, since the sentinel is then a new
  // element. The dependency on `loading` re-arms it too, so an answer that
  // lands with the sentinel still on screen asks again straight away.
  useEffect(() => {
    const end = sentinel.current
    if (!end) return
    const watcher = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !loading) setLimit((n) => n * 2)
    })
    watcher.observe(end)
    return () => watcher.disconnect()
  }, [list.length, limit, loading])

  const matches = (r: Run, at: Opened) =>
    r.ID === at.id || (at.id < 0 && r.Job === at.job && Date.parse(r.Started) === Date.parse(at.started))
  const shownRun = open ? (all.find((r) => matches(r, open.at)) ?? open.run) : null
  const narrowed = job !== '' || show !== 'all' || since !== '' || until !== '' || query !== ''

  return (
    <>
      {list.length === 0 ? (
        <Empty art={loading ? undefined : 'history'}>{loading ? t('history.working') : narrowed ? t('history.noMatch') : t('history.empty')}</Empty>
      ) : (
        <RunDays
          runs={list}
          withToday={!narrowed}
          onOpen={(r) => setOpen({ at: { id: r.ID, job: r.Job, started: r.Started }, run: r })}
        />
      )}
      {/* An observed sentinel rather than scroll arithmetic, because the
          window scrolls, not a box of the list's own. Only present when the
          answer filled the limit. */}
      {all.length >= limit && (
        <div ref={sentinel} className="flex justify-center py-2 text-meta text-stone-textMuted">
          {loading ? t('history.working') : ''}
        </div>
      )}
      {shownRun && <RunSheet run={shownRun} onClose={() => setOpen(null)} />}
    </>
  )
}

/** How tall the band's columns may grow, in pixels. */
const BAND_HEIGHT = 88

/** A day folds its quiet runs into one row once it has more of them than this. */
const FOLD_FROM = 5

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const fromKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

// Counted by calendar days, so a run at 23:59 was yesterday at 00:01.
const daysAgo = (d: Date, now: Date) =>
  Math.round((fromKey(dayKey(now)).getTime() - fromKey(dayKey(d)).getTime()) / 86_400_000)

/** Which of a sentence's plural forms a count takes in a language. */
const formOf = (lang: string, n: number) => new Intl.PluralRules(lang).select(n)

/** A run that finished cleanly and touched nothing, which a busy day folds away. */
const quiet = (r: Run) =>
  !r.Running &&
  !r.Err &&
  !r.Stopped &&
  r.Copied + r.Moved + r.Trashed + r.Conflicts + r.Skipped + r.DirsMade + r.DirsRemoved === 0

/**
 * The month at a glance over the runs: how many there were, how many failed
 * and when the last one ran, with a column per day where the failures sit on
 * top in red and today stands in a frame of its own.
 */
function RunsBand({ job, latest }: { job?: string; latest?: string }) {
  const { t, lang, locale } = useT()
  const [stats, setStats] = useState<HistoryStats | null>(null)

  useEffect(() => {
    let live = true
    api
      .historyStats(job)
      .then((got) => live && setStats(got))
      // The list underneath is the page's content, so a band that cannot be read is left out.
      .catch(() => live && setStats(null))
    return () => {
      live = false
    }
  }, [job])

  if (!stats || stats.rows.length === 0) return null

  const count = new Intl.NumberFormat(lang)
  const runs = (n: number) => t(`runDay.runs.${formOf(lang, n)}`, { count: count.format(n) })
  const today = dayKey(new Date())
  // Scaled against the busiest day, since a fixed scale flattens either a quiet setup or a busy one.
  const busiest = Math.max(1, ...stats.rows.map((r) => r.runs))
  const short = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' })
  const sub = [
    stats.totals.failed > 0 ? t('runBand.failedOf', { count: count.format(stats.totals.failed) }) : null,
    latest ? lastRun(new Date(latest), locale, t) : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div data-new="runs-band" className="flex flex-col gap-4 rounded-card bg-stone-surface2 p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="flex flex-col gap-0.5">
          <span className="text-body font-semibold text-stone-text">
            {t('runBand.window', { runs: runs(stats.totals.runs), days: stats.days })}
          </span>
          {sub && <span className="text-subline text-stone-textSub">{sub}</span>}
        </div>
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-stone-textSub">
          <Legend swatch="bg-accent">{t('runBand.ran')}</Legend>
          <Legend swatch="bg-statusFailSolid">{t('runBand.failed')}</Legend>
          <Legend swatch="border border-accent bg-accentSoft">{t('runDay.today')}</Legend>
        </ul>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-end gap-1.5" style={{ height: BAND_HEIGHT }} aria-hidden>
          {stats.rows.map((r) => {
            const fine = r.runs - r.failed
            const bars = (
              <div className="flex w-full flex-col justify-end gap-[3px]">
                {r.failed > 0 && (
                  <div className="rounded-full bg-statusFailSolid" style={{ height: Math.max(4, Math.round((r.failed / busiest) * BAND_HEIGHT)) }} />
                )}
                {fine > 0 && (
                  <div className="rounded-[3px] bg-accent" style={{ height: Math.max(3, Math.round((fine / busiest) * BAND_HEIGHT)) }} />
                )}
                {r.runs === 0 && <div className="h-[3px] rounded-full bg-stone-surface3" />}
              </div>
            )
            return r.day === today ? (
              <div
                key={r.day}
                data-tip={`${t('runDay.today')}, ${runs(r.runs)}`}
                className="flex h-full min-w-[4px] flex-1 items-end rounded-[6px] border border-accent bg-accentSoft p-[3px]"
              >
                {bars}
              </div>
            ) : (
              <div key={r.day} data-tip={`${short.format(fromKey(r.day))}, ${runs(r.runs)}`} className="flex h-full min-w-[4px] flex-1 items-end">
                {bars}
              </div>
            )
          })}
        </div>
        <div className="flex gap-1.5 text-meta text-stone-textSub" aria-hidden>
          {stats.rows.map((r, i) => {
            const end = i === stats.rows.length - 1
            // A date under every seventh column, except close to the end, where today's name needs the room.
            const label = r.day === today ? t('runDay.today') : i % 7 === 0 && i < stats.rows.length - 3 ? short.format(fromKey(r.day)) : ''
            return (
              <div key={r.day} className="relative h-4 min-w-[4px] flex-1">
                {label && (
                  <span
                    className={`absolute top-0 whitespace-nowrap ${end ? 'end-0 font-semibold text-stone-text' : i === 0 ? 'start-0' : 'start-1/2 -translate-x-1/2 rtl:translate-x-1/2'}`}
                  >
                    {label}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function Legend({ swatch, children }: { swatch: string; children: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <span aria-hidden className={`h-2.5 w-2.5 rounded-[3px] ${swatch}`} />
      {children}
    </li>
  )
}

/** When the latest run started, today and yesterday by name, the rest of the week by weekday. */
function lastRun(at: Date, locale: string, t: Translate): string {
  const ago = daysAgo(at, new Date())
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(at)
  const day =
    ago === 0 || ago === 1
      ? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-ago, 'day')
      : ago < 7
        ? new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(at)
        : new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(at)
  return t('runBand.last', { day, time })
}

/**
 * The runs as one list per day under the day's name, newest first. Runs that
 * changed something or went wrong stand on their own row, and on a busy day
 * the quiet ones fold into one row that opens on a click.
 */
function RunDays({ runs, onOpen, withToday }: { runs: Run[]; onOpen: (r: Run) => void; withToday: boolean }) {
  const { t, lang } = useT()
  const [opened, setOpened] = useState<Set<string>>(new Set())
  const now = new Date()
  const count = new Intl.NumberFormat(lang)

  const days: { key: string; runs: Run[] }[] = []
  for (const r of runs) {
    const key = dayKey(new Date(r.Started))
    const last = days[days.length - 1]
    if (last?.key === key) last.runs.push(r)
    else days.push({ key, runs: [r] })
  }
  // An unfiltered list starts at today even when nothing has run yet, so yesterday is not read as today.
  const showToday = withToday && days[0]?.key !== dayKey(now)

  const toggle = (key: string) =>
    setOpened((was) => {
      const next = new Set(was)
      if (!next.delete(key)) next.add(key)
      return next
    })

  return (
    <div data-new="run-days" className="flex flex-col gap-5">
      {showToday && (
        <section className="flex flex-col gap-2">
          <DayHead day={now} now={now} />
          <div className="flex min-h-11 items-center gap-3 rounded-card bg-stone-surface2 px-4 text-subline text-stone-textSub">
            <span aria-hidden className="h-[7px] w-[7px] shrink-0 rounded-full border border-stone-textMuted" />
            {t('runDay.nothingToday')}
          </div>
        </section>
      )}
      {days.map(({ key, runs: all }) => {
        const still = all.filter(quiet)
        const folds = still.length > FOLD_FROM
        const shown = folds ? all.filter((r) => !quiet(r)) : all
        const open = opened.has(key)
        const stillCount = { count: count.format(still.length) }
        return (
          <section key={key} className="flex flex-col gap-2">
            <DayHead day={fromKey(key)} now={now} total={t(`runDay.runs.${formOf(lang, all.length)}`, { count: count.format(all.length) })} />
            <ul className="divide-y divide-stone-border overflow-hidden rounded-card bg-stone-surface2">
              {shown.map((r) => (
                <DayRun key={`${r.Job}\n${r.Started}`} run={r} onOpen={() => onOpen(r)} />
              ))}
              {folds && (
                <li>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => toggle(key)}
                    className="flex min-h-11 w-full items-center gap-3 px-4 text-start text-subline text-stone-textSub hover:bg-hover"
                  >
                    <span aria-hidden className="h-[7px] w-[7px] shrink-0 rounded-full border border-statusOkSolid" />
                    <span className="min-w-0 flex-1">
                      {shown.length === 0
                        ? t(`runDay.allQuiet.${formOf(lang, still.length)}`, stillCount)
                        : t(`runDay.moreQuiet.${formOf(lang, still.length)}`, stillCount)}
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-stone-text">
                      {open ? t('runDay.hide') : t('runDay.show')}
                      <IconExpand aria-hidden className={`h-3 w-3 transition-transform${open ? ' rotate-180' : ''}`} />
                    </span>
                  </button>
                </li>
              )}
              {folds && open && still.map((r) => <DayRun key={`${r.Job}\n${r.Started}`} run={r} onOpen={() => onOpen(r)} />)}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function DayHead({ day, now, total }: { day: Date; now: Date; total?: string }) {
  const { t, locale } = useT()
  const ago = daysAgo(day, now)
  const near = ago === 0 || ago === 1
  const name =
    ago === 0
      ? t('runDay.today')
      : ago === 1
        ? t('runDay.yesterday')
        : capitalized(new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(day), locale)
  const date = new Intl.DateTimeFormat(locale, {
    ...(near ? { weekday: 'long' as const } : {}),
    day: 'numeric',
    month: 'long',
    ...(day.getFullYear() !== now.getFullYear() ? { year: 'numeric' as const } : {}),
  }).format(day)
  return (
    <h3 className="flex items-baseline gap-2 px-1">
      <span className="text-body font-semibold text-stone-text">{name}</span>
      <span className="text-subline text-stone-textSub">{date}</span>
      {total && <span className="glim-num ms-auto text-subline text-stone-textSub">{total}</span>}
    </h3>
  )
}

/** One run on its day: a dot for how it went, the job, what it did in a short line, how long it took and when. */
function DayRun({ run: r, onOpen }: { run: Run; onOpen: () => void }) {
  const { t, lang, locale } = useT()
  const length = runLength(r, t, lang)
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(r.Started))
  const dot = r.Running
    ? 'bg-accent glim-live'
    : r.Err
      ? 'bg-statusFailSolid'
      : r.Stopped
        ? 'bg-statusNeutralSolid'
        : r.Conflicts > 0 || r.Skipped > 0
          ? 'bg-statusWarnSolid'
          : 'bg-statusOkSolid'

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-11 w-full flex-wrap items-center gap-x-4 gap-y-0.5 px-4 py-2 text-start hover:bg-hover sm:grid sm:grid-cols-[auto_minmax(6rem,13rem)_minmax(0,1fr)_4rem_6rem]"
      >
        <span aria-hidden className={`h-[7px] w-[7px] shrink-0 rounded-full ${dot}`} />
        <span className="min-w-0 flex-1 truncate text-body font-semibold text-stone-text">{r.Job}</span>
        <span className="min-w-0 text-subline max-sm:order-last max-sm:basis-full max-sm:ps-[calc(7px+1rem)]">
          <RunSummary run={r} />
        </span>
        <span className="glim-num shrink-0 whitespace-nowrap text-end text-subline text-stone-textSub">{length}</span>
        <span className="glim-num shrink-0 whitespace-nowrap text-end text-subline font-medium text-stone-text">
          {t('runDay.clock', { time })}
        </span>
      </button>
    </li>
  )
}

/** What a run did, naming only the figures that are not zero, or why it did not get through. */
function RunSummary({ run: r }: { run: Run }) {
  const { t, lang } = useT()
  if (r.Err) return <span className="text-statusFail [overflow-wrap:anywhere]">{failureLine(r.Err, r.Failure, t, lang)}</span>

  const count = new Intl.NumberFormat(lang)
  const n = (value: number) => ({ count: count.format(value) })
  const parts: { text: string; warn?: boolean }[] = []
  if (r.Copied) parts.push({ text: t('runDay.copied', n(r.Copied)) })
  if (r.Moved) parts.push({ text: t('runDay.moved', n(r.Moved)) })
  if (r.Trashed) parts.push({ text: t(r.NoTrash ? 'runDay.deleted' : 'runDay.trashed', n(r.Trashed)) })
  if (r.DirsMade) parts.push({ text: t(`runDay.dirsMade.${formOf(lang, r.DirsMade)}`, n(r.DirsMade)) })
  if (r.DirsRemoved) parts.push({ text: t(`runDay.dirsRemoved.${formOf(lang, r.DirsRemoved)}`, n(r.DirsRemoved)) })
  if (r.Conflicts) parts.push({ text: t(`runDay.conflicts.${formOf(lang, r.Conflicts)}`, n(r.Conflicts)), warn: true })
  if (r.Skipped) parts.push({ text: t('runDay.skipped', n(r.Skipped)), warn: true })
  if (r.Bytes) parts.push({ text: t('runDay.sent', { size: bytes(r.Bytes, lang) }) })

  return (
    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-stone-textSub">
      {r.Running && (
        <Badge tone="active" className="glim-live">
          {t('status.running')}
        </Badge>
      )}
      {r.Stopped && <Badge tone="neutral">{t('status.stopped')}</Badge>}
      {parts.length === 0 && !r.Running && !r.Stopped && <span>{t('runDay.unchanged')}</span>}
      {parts.map((p, i) => (
        <span key={p.text} className="whitespace-nowrap">
          {i > 0 && <span aria-hidden>· </span>}
          <span className={p.warn ? 'font-semibold text-statusWarn' : undefined}>{p.text}</span>
        </span>
      ))}
    </span>
  )
}

/**
 * One run as one row: the job, a badge for anything that went otherwise than
 * planned, how long it took and its time. A run that worked carries only the
 * green dot.
 */
export function RunRow({
  run: r,
  onOpen,
  withJob = true,
  columns,
}: {
  run: Run
  onOpen: () => void
  withJob?: boolean
  /** The list's column layout, which only History's runs have. */
  columns?: Columns
}) {
  const { t, lang, locale } = useT()
  // Only a run with nothing to report wears the green dot; the others say what went otherwise.
  const fine = !r.Running && !r.Err && !r.Stopped && r.Conflicts === 0
  const length = runLength(r, t, lang)
  return (
    <li
      onClick={onOpen}
      className={`glim-row flex min-h-11 cursor-pointer items-center gap-x-3 gap-y-1 rounded-control px-2 py-1.5 hover:bg-hover max-sm:flex-wrap${
        columns ? ' md:grid md:[grid-template-columns:var(--list-cols)]' : ''
      }`}
    >
      <button
        type="button"
        style={columns?.cell('job')}
        onClick={(e) => {
          e.stopPropagation()
          onOpen()
        }}
        className={`min-w-0 flex-1 text-start text-body text-stone-text [overflow-wrap:anywhere]${columns ? ' md:truncate' : ''}`}
      >
        {withJob ? (
          <span className="font-medium">{r.Job}</span>
        ) : (
          <span className="flex items-center gap-1.5">
            {fine && <span aria-hidden className="h-[7px] w-[7px] shrink-0 rounded-full bg-statusOkSolid" />}
            <span className="glim-num">{dayTime(r.Started, locale, (p) => t('list.when', p))}</span>
          </span>
        )}
      </button>
      {/* One cell for the badges where the row has columns, none of its own otherwise. */}
      <span style={columns?.cell('state')} className={columns ? 'flex min-w-0 flex-wrap items-center gap-1.5 md:flex-nowrap md:overflow-hidden' : 'contents'}>
        {r.Running && (
          <Badge tone="active" className="glim-live">
            {t('status.running')}
          </Badge>
        )}
        {r.Err && <Badge tone="fail">{t('status.failed')}</Badge>}
        {r.Stopped && <Badge tone="neutral">{t('status.stopped')}</Badge>}
        {/* Where the figures have their columns these two would only repeat them. */}
        {r.Conflicts > 0 && (
          <Badge tone="warn" className={columns ? 'md:hidden' : undefined}>
            {capitalized(t('history.conflicts', { count: r.Conflicts }), lang)}
          </Badge>
        )}
        {r.Skipped > 0 && (
          <Badge className={columns ? 'md:hidden' : undefined}>{capitalized(t('history.left', { count: r.Skipped }), lang)}</Badge>
        )}
      </span>
      {/* The grid needs the cell even while the run goes, or the time would slide into its column. */}
      {(length || columns) && (
        <span
          data-new={length ? 'run-length' : undefined}
          style={columns?.cell('took')}
          className="glim-num shrink-0 whitespace-nowrap text-subline text-stone-textSub"
        >
          {length}
        </span>
      )}
      {columns &&
        figures(r, lang).map(([id, value]) => (
          <span
            key={id}
            data-col={id}
            style={columns.cell(id)}
            className="glim-num shrink-0 whitespace-nowrap text-subline text-stone-textSub max-md:hidden"
          >
            {value}
          </span>
        ))}
      {withJob && (
        <span
          style={columns?.cell('when')}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap text-subline text-stone-textSub${columns ? ' md:justify-end' : ''}`}
        >
          {fine && <span aria-hidden className="h-[7px] w-[7px] rounded-full bg-statusOkSolid" />}
          <span className="glim-num">{dayTime(r.Started, locale, (p) => t('list.when', p))}</span>
        </span>
      )}
    </li>
  )
}

/** The cells under RUN_FIGURES, in their order there. */
function figures(r: Run, lang: string): [string, string][] {
  const count = new Intl.NumberFormat(lang)
  return [
    ['copied', count.format(r.Copied)],
    ['moved', count.format(r.Moved)],
    ['removed', count.format(r.Trashed)],
    ['left', count.format(r.Skipped)],
    ['conflicts', count.format(r.Conflicts)],
    ['bytes', bytes(r.Bytes ?? 0, lang)],
  ]
}
