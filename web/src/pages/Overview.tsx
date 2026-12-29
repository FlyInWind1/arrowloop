import type { MouseEvent } from 'react'
import { StatusSummary, type StatusNeed, type StatusTile } from '@glimstone/react/StatusSummary'

import { IconAction } from '../components/IconAction'
import { IconAdd, IconPlay, IconStop } from '../components/glyphs'
import { useConfigErrors } from '../components/JobEditor'
import { useJobMenu } from '../components/JobMenu'
import { HostNotices } from '../components/HostNotices'
import { WaitingBackupNotice } from '../components/WaitingBackupNotice'
import { InstanceSummary } from '../components/InstanceSummary'
import { JobStatusLine } from '../components/JobStatusLine'
import { Menu, type MenuEntry } from '../components/Menu'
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
import { needsSomebody, type Finding } from '../lib/anomalies'
import { api, type Job, type OpenConflict, type RunEvent, type Run } from '../lib/api'
import { dayTime, dayTimeWithin } from '../lib/dayTime'
import { useT, type TranslationKey } from '../lib/i18n'
import { own } from '../lib/own'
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
 * order with their last and next run, the latest runs and whether the paired
 * instances are connected. The counts come from the shell, the same ones the rail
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
  const waiting = findings.filter(needsSomebody).length
  const head = headOf({
    jobs,
    conflicts: counts.conflicts,
    held: waiting,
    notes: anomalies ? findings.length - waiting : 0,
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
      <HostNotices />
      <WaitingBackupNotice />
      {head.headline !== 'empty' && (
        <Summary
          headline={head.headline}
          jobs={jobs}
          paused={!!settings.draft.pauseAutomatic}
          failed={jobs.filter(failing).length}
          conflicts={counts.conflicts}
          findings={anomalies ? counts.findings : waiting}
          reviewAt={anomalies ? '/anomalies' : '/jobs'}
        />
      )}

      {empty ? (
        <Card title={t('nav.jobs')} hueIndex={0}>
          <Empty art="jobs">{t('jobs.none')}</Empty>
        </Card>
      ) : (
        // Side by side where there is room, the jobs taking the larger part.
        <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:gap-6">
          <Card title={t('nav.jobs')} hueIndex={1}>
            <ul className="@container -mx-2 flex flex-col">
              {jobs.map((job) => (
                <JobLine
                  key={job.name}
                  job={job}
                  more={menu.more(job)}
                  held={findings.find((f) => f.held && f.job === job.name)}
                  note={findings.find((f) => !f.held && f.job === job.name)}
                  conflict={conflicts.some((c) => c.job === job.name)}
                  event={own(progress, job.name)}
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

      <InstanceSummary hueIndex={3} />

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

/**
 * The page's opening sentence beside its mark with the quiet line under it, and
 * beside it a tile for each count that wants something, leading to where it is
 * taken care of. A count of zero is left out. With nothing waiting the tiles
 * say how many jobs are in order and when the last run ended.
 */
function Summary({
  headline,
  jobs,
  paused,
  failed,
  conflicts,
  findings,
  reviewAt,
}: {
  headline: Exclude<Headline, 'empty'>
  jobs: Job[]
  paused: boolean
  failed: number
  conflicts: number
  findings: number
  reviewAt: string
}) {
  const { t, locale } = useT()
  const { last, next } = lastAndNext(jobs)
  const when = (at: string) => dayTimeWithin(at, locale, (p) => t('list.when', p))
  const go = (label: string, to: string) => ({ label, labelKey: null, onClick: () => navigate(to) })
  const needs: StatusNeed[] = [
    { count: failed, tone: 'fail', label: t('status.failed'), action: go(t('overview.need.show'), '/jobs') },
    { count: conflicts, tone: 'warn', label: t('nav.conflicts'), action: go(t('overview.need.resolve'), '/conflicts') },
    { count: findings, tone: 'info', label: t('nav.anomalies'), action: go(t('overview.need.review'), reviewAt) },
  ]
  const calm = needs.every((need) => !need.count)
  const ahead = paused ? t('automatic.paused') : next && t('jobs.fact.next', { when: when(next) })
  // A calm head shows the last run in its own tile, so the line keeps only what comes next.
  const line = (calm ? [ahead] : [last && t('jobs.lastRun', { when: when(last) }), ahead]).filter(Boolean).join(' · ')
  const inOrder: StatusTile[] = [
    { figure: jobs.length, tone: 'ok', label: t('overview.tile.inOrder'), action: go(t('overview.need.show'), '/jobs') },
    ...(last
      ? [
          {
            figure: dayTime(last, locale, (p) => p.time),
            label: t('overview.tile.lastRun'),
            note: t('overview.tile.clean', { day: dayTime(last, locale, (p) => p.day) }),
          },
        ]
      : []),
  ]

  return (
    <section data-testid="overview-head" data-new="overview">
      <StatusSummary
        tiles
        tone={calm ? 'ok' : failed > 0 ? 'fail' : 'warn'}
        title={headline === 'needs' ? t('overview.head.waiting') : t(HEADLINE[headline])}
        detail={line || undefined}
        needs={needs}
        calm={inOrder}
      />
    </section>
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
  const when = (at: string) => dayTimeWithin(at, locale, (p) => t('list.when', p))
  // The status of a job that ran fine is already the time of that run.
  const last = status !== 'last' && job.recent[0]
  const next = job.nextRun && !job.disabled ? job.nextRun : ''
  return (
    <li
      data-job={job.name}
      onClick={() => open(job.name)}
      className="glim-row flex cursor-pointer items-center gap-3 rounded-control px-2 py-2 hover:bg-hover"
    >
      {/* In a narrow list the status goes under the name, so the name keeps its room. */}
      <span className="flex min-w-0 flex-1 flex-col gap-1 @xl:flex-row @xl:items-center @xl:gap-3">
        <span className="flex min-w-0 flex-col gap-0.5 @xl:flex-1">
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
        <span data-testid="job-status" className="flex shrink-0 @xl:justify-end">
          <JobStatusLine job={job} status={status} heldFinding={held?.id} noteFinding={note?.id} event={event} />
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5" onClick={keepInLine}>
        <span className="me-2.5 hidden @md:flex">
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
