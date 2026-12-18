import type { MouseEvent } from 'react'
import { StatusSummary } from '@glimstone/react/StatusSummary'

import { IconAction } from '../components/IconAction'
import { IconAdd, IconPlay, IconStop } from '../components/glyphs'
import { useConfigErrors } from '../components/JobEditor'
import { useJobMenu } from '../components/JobMenu'
import { JobStatusLine } from '../components/JobStatusLine'
import { Menu, type MenuEntry } from '../components/Menu'
import { OtherInstances } from '../components/OtherInstances'
import { PageAction, PageActions } from '../components/PageActions'
import { RecentRun } from '../components/RecentRun'
import { RunLegend } from '@glimstone/react/RunLegend'
import { RunStrip } from '@glimstone/react/RunStrip'
import { Empty, Stack } from '../components/Shell'
import { Button } from '../lib/glimstone/Button'
import { Card } from '../lib/glimstone/Card'
import { useJobConfig } from './Editor'
import { openHistory } from './History'
import { useEngineSettings } from './settings/engineSettings'
import type { Finding } from '../lib/anomalies'
import { api, type Job, type OpenConflict, type RunEvent, type Run } from '../lib/api'
import { dayTime } from '../lib/dayTime'
import { useT, type TranslationKey } from '../lib/i18n'
import { useNarrow } from '../lib/narrow'
import { jobStatus } from '../lib/jobList'
import type { NavCounts } from '../lib/navModel'
import { useOpenJob } from '../lib/openJob'
import { failing, headOf, lastAndNext, type Headline } from '../lib/overviewHead'
import { Link, navigate } from '../lib/router'
import { anyStopped, jobRunMarks } from '../lib/runMarks'
import { useRunsText } from '../lib/runsText'
import { useStartStop } from '../lib/startStop'
import { useToast } from '../lib/toast'

/** How many of the latest runs the Overview lists. History holds the rest. */
const RECENT = 5

const HEADLINE: Record<Exclude<Headline, 'needs' | 'empty'>, TranslationKey> = {
  running: 'overview.running',
  notes: 'overview.head.notes',
  allGood: 'overview.head.allGood',
}

/**
 * How the whole install stands at a glance: one sentence about it with the
 * counts that want something, each leading to its page, the jobs in their own
 * order with their last and next run, the latest runs and the jobs of the
 * paired instances. The counts come from the shell, the same ones the rail
 * shows, so the two never disagree.
 */
export function Overview({
  jobs,
  runs,
  findings,
  conflicts = [],
  counts,
  anomalies,
  progress,
  onSaved,
}: {
  jobs: Job[]
  /** The latest runs across every job, newest first. */
  runs: Run[]
  /** The open findings, which decide a held job's status. */
  findings: Finding[]
  conflicts?: Pick<OpenConflict, 'job'>[]
  counts: NavCounts
  /** Whether the anomaly notes are switched on. */
  anomalies: boolean
  progress: Record<string, RunEvent>
  onSaved: () => void
}) {
  const { t } = useT()
  const runsText = useRunsText()
  const push = useToast()
  const config = useJobConfig(onSaved)
  useConfigErrors(config)
  const menu = useJobMenu(config)

  const empty = jobs.length === 0
  const held = findings.filter((f) => f.held)
  const head = headOf({
    jobs,
    conflicts: counts.conflicts,
    held: anomalies ? held.length : 0,
    notes: anomalies ? findings.length - held.length : 0,
  })
  const running = jobs.filter((j) => j.running)
  // Paused jobs and drafts stay out of "run all", as they would on a schedule.
  const ready = jobs.filter((j) => !j.disabled && !j.running && j.left && j.right)
  const settings = useEngineSettings()

  function add() {
    const at = config.add()
    if (at !== null) menu.edit(at, true)
  }

  // Each job is asked on its own, so one refusal leaves the others going.
  function everyJob(names: string[], act: (name: string) => Promise<unknown>) {
    void Promise.allSettled(names.map((name) => act(name))).then((answers) => {
      onSaved()
      const refused = answers.find((a): a is PromiseRejectedResult => a.status === 'rejected')
      if (refused) push((refused.reason as Error).message, 'fail')
    })
  }

  return (
    <Stack>
      {head.headline !== 'empty' && (
        <Summary
          headline={head.headline}
          jobs={jobs}
          paused={!!settings.draft.pauseAutomatic}
          failed={jobs.filter(failing).length}
          conflicts={counts.conflicts}
          findings={anomalies ? counts.findings : 0}
        />
      )}

      {empty ? (
        <Card title={t('nav.jobs')} hueIndex={0}>
          <Empty art="jobs">{t('jobs.none')}</Empty>
        </Card>
      ) : (
        // Side by side where there is room, the jobs taking the larger part.
        <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:gap-6">
          <Card title={t('nav.jobs')} hint={t('overview.jobsHint')} hueIndex={1}>
            <ul className="-mx-2 flex flex-col">
              {jobs.map((job) => (
                <JobLine
                  key={job.name}
                  job={job}
                  more={menu.more(job)}
                  held={findings.find((f) => f.held && f.job === job.name)}
                  note={findings.find((f) => !f.held && f.job === job.name)}
                  conflict={conflicts.some((c) => c.job === job.name)}
                  event={progress[job.name]}
                  onAnswered={onSaved}
                />
              ))}
            </ul>
            <div className="mt-3 hidden border-t border-stone-border pt-3 sm:block">
              <RunLegend stopped={anyStopped(jobs)} text={runsText} />
            </div>
          </Card>

          <Card title={t('activity.recent')} hueIndex={2}>
            {runs.length === 0 ? (
              <Empty art="history">{t('history.empty')}</Empty>
            ) : (
              <div className="flex flex-col gap-4">
                <ul className="flex flex-col gap-3">
                  {runs.slice(0, RECENT).map((r) => (
                    <RecentRun key={r.ID} run={r} />
                  ))}
                </ul>
                <div className="flex justify-end">
                  <Button label={t('history.showAll')} labelKey="history.showAll" onClick={() => openHistory('runs')} />
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      <OtherInstances firstHue={3} />

      {menu.windows}

      <PageActions>
        {empty ? (
          <PageAction primary label={t('edit.add')} labelKey="edit.add" glyph={<IconAdd />} disabled={!config.jobs} onClick={add} />
        ) : running.length > 0 ? (
          <PageAction
            primary
            label={t('jobs.stopAll')}
            labelKey="jobs.stopAll"
            glyph={<IconStop />}
            onClick={() => everyJob(running.map((j) => j.name), api.stopJob)}
          />
        ) : (
          <PageAction
            primary
            label={t('jobs.runAll')}
            labelKey="jobs.runAll"
            glyph={<IconPlay />}
            disabled={ready.length === 0}
            onClick={() => everyJob(ready.map((j) => j.name), api.run)}
          />
        )}
      </PageActions>
    </Stack>
  )
}

type TileTone = 'fail' | 'warn' | 'info' | 'ok' | 'neutral'

const TILE: Record<TileTone, { ground: string; ink: string }> = {
  fail: { ground: 'bg-statusFailBg hover:bg-statusFailWashHover', ink: 'text-statusFail' },
  warn: { ground: 'bg-statusWarnBg hover:bg-statusWarnWashHover', ink: 'text-statusWarn' },
  info: { ground: 'bg-statusInfoBg hover:bg-[color-mix(in_srgb,var(--status-info-solid)_22%,transparent)]', ink: 'text-statusInfo' },
  ok: { ground: 'bg-statusOkBg hover:bg-statusOkWashHover', ink: 'text-statusOk' },
  neutral: { ground: 'bg-statusNeutralBg', ink: 'text-stone-text' },
}

/**
 * The page's opening sentence beside its mark with the quiet line under it, and
 * to its right a tile for each count that wants something, leading to where it
 * is taken care of. A count of zero is left out. With nothing waiting the
 * tiles say how many jobs are in order and when the last run ended.
 */
function Summary({
  headline,
  jobs,
  paused,
  failed,
  conflicts,
  findings,
}: {
  headline: Exclude<Headline, 'empty'>
  jobs: Job[]
  paused: boolean
  failed: number
  conflicts: number
  findings: number
}) {
  const { t, locale } = useT()
  const { last, next } = lastAndNext(jobs)
  const when = (at: string) => dayTime(at, locale, (p) => t('list.when', p))
  const counts: TileProps[] = [
    { count: failed, tone: 'fail', label: t('status.failed'), action: t('overview.need.show'), to: '/jobs' },
    { count: conflicts, tone: 'warn', label: t('nav.conflicts'), action: t('overview.need.resolve'), to: '/conflicts' },
    { count: findings, tone: 'info', label: t('nav.anomalies'), action: t('overview.need.review'), to: '/anomalies' },
  ]
  const waiting = counts.filter((tile) => tile.count)
  const calm = waiting.length === 0
  const ahead = paused ? t('automatic.paused') : next && t('jobs.fact.next', { when: when(next) })
  // A calm head shows the last run in its own tile, so the line keeps only what comes next.
  const line = (calm ? [ahead] : [last && t('jobs.lastRun', { when: when(last) }), ahead]).filter(Boolean).join(' · ')
  const tiles: TileProps[] = calm
    ? [
        { count: jobs.length, tone: 'ok', label: t('overview.tile.inOrder'), action: t('overview.need.show'), to: '/jobs' },
        ...(last
          ? [
              {
                figure: dayTime(last, locale, (p) => p.time),
                tone: 'neutral' as const,
                label: t('overview.tile.lastRun'),
                action: t('overview.tile.clean', { day: dayTime(last, locale, (p) => p.day) }),
              },
            ]
          : []),
      ]
    : waiting

  return (
    <section
      data-testid="overview-head"
      data-new="overview"
      className="glim-card flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-center lg:gap-8"
    >
      <StatusSummary
        className="min-w-0 flex-1"
        tone={calm ? 'ok' : failed > 0 ? 'fail' : 'warn'}
        title={headline === 'needs' ? t('overview.head.waiting') : t(HEADLINE[headline])}
        detail={line || undefined}
      />
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3 lg:flex">
        {tiles.map((tile) => (
          <Tile key={tile.label} {...tile} />
        ))}
      </ul>
    </section>
  )
}

type TileProps = {
  tone: TileTone
  label: string
  /** What the link says, or the quiet line of a tile that leads nowhere. */
  action: string
  count?: number
  /** Text in the number's place, such as a time. */
  figure?: string
  to?: string
}

/** One count at the size of the head, in the colour of its state. */
function Tile({ tone, label, action, count, figure, to }: TileProps) {
  const look = TILE[tone]
  const body = (
    <>
      <span className={`glim-num text-status font-bold leading-tight ${look.ink}`}>
        {figure ?? count}
      </span>
      <span className="text-body font-semibold text-stone-text">{label}</span>
      {to ? (
        <span className={`mt-1.5 flex items-center gap-1 text-subline font-medium ${look.ink}`}>
          {action}
          <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3 w-3 rtl:-scale-x-100" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 3.5 10.5 8 6 12.5" />
          </svg>
        </span>
      ) : (
        <span className="mt-1.5 text-subline text-stone-textSub">{action}</span>
      )}
    </>
  )
  const box = `flex h-full w-full flex-col items-start gap-0.5 rounded-control px-4 py-3.5 text-start lg:w-[10.5rem] ${look.ground}`
  return (
    <li>
      {to ? (
        <button type="button" className={`${box} cursor-pointer transition-colors`} onClick={() => navigate(to)}>
          {body}
        </button>
      ) : (
        <div className={box}>{body}</div>
      )}
    </li>
  )
}

// A click on something inside the line that acts by itself must not open the job.
function keepInLine(e: MouseEvent) {
  e.stopPropagation()
}

/**
 * One job on one line, as the compact job list draws it: its name, its status,
 * when it ran last and runs next, Run now and More, and at the end its last
 * runs. A click anywhere else opens the job.
 */
function JobLine({
  job,
  more,
  held,
  note,
  conflict,
  event,
  onAnswered,
}: {
  job: Job
  more: MenuEntry[]
  held?: Finding
  note?: Finding
  conflict: boolean
  event?: RunEvent
  onAnswered: () => void
}) {
  const { t, locale } = useT()
  const runsText = useRunsText()
  const open = useOpenJob()
  const narrow = useNarrow()
  const status = jobStatus(job, { held: !!held, conflict, notes: !!note })
  const startStop = useStartStop(job, onAnswered)
  const when = (at: string) => dayTime(at, locale, (p) => t('list.when', p))
  // The status of a job that ran fine is already the time of that run.
  const last = status !== 'last' && job.recent[0]
  const next = job.nextRun && !job.disabled ? job.nextRun : ''
  return (
    <li
      data-job={job.name}
      onClick={() => open(job.name)}
      className="glim-row flex cursor-pointer items-center gap-3 rounded-control px-2 py-2 hover:bg-hover"
    >
      {/* On a phone the status goes under the name, so the name keeps its room. */}
      <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
        <span className="flex min-w-0 flex-col gap-0.5 sm:flex-1">
          <Link
            to={`/jobs/${encodeURIComponent(job.name)}`}
            onClick={keepInLine}
            className="min-w-0 truncate text-body font-medium text-stone-text hover:underline"
          >
            {job.name}
          </Link>
          {(last || next) && (
            <span className="glim-num flex flex-wrap gap-x-3 text-subline text-stone-textSub">
              {last && <span>{t('jobs.lastRun', { when: when(last.Finished) })}</span>}
              {next && <span>{t('jobs.fact.next', { when: when(next) })}</span>}
            </span>
          )}
        </span>
        <span data-testid="job-status" className="flex shrink-0 sm:justify-end">
          <JobStatusLine job={job} status={status} heldFinding={held?.id} noteFinding={note?.id} event={event} />
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5" onClick={keepInLine}>
        <span className="me-2.5 hidden sm:flex">
          <RunStrip runs={jobRunMarks(job, !!held)} text={runsText} />
        </span>
        <Menu label={t('list.more')} labelKey="list.more" items={more} glyphOnly />
        <IconAction
          title={startStop.label}
          labelKey={startStop.labelKey}
          hint={startStop.hint}
          disabled={startStop.disabled}
          className={narrow ? 'glim-glyph-only' : ''}
          onClick={startStop.press}
        />
      </span>
    </li>
  )
}
