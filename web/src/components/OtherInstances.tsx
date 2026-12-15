import { useCallback, useEffect, useState, type ReactNode } from 'react'

import { IconAction } from './IconAction'
import { JobStatusLine } from './JobStatusLine'
import { Menu, type MenuItem } from './Menu'
import { RecentRun } from './RecentRun'
import { Empty } from './Shell'
import { api, type Job, type OtherInstance } from '../lib/api'
import { dayTime } from '../lib/dayTime'
import { Card } from '../lib/glimstone/Card'
import { SubCard } from '../lib/glimstone/SubCard'
import { useT, type Translate, type TranslationKey } from '../lib/i18n'
import { jobStatus, latestRuns } from '../lib/jobList'
import { useNarrow } from '../lib/narrow'
import { kindName, seenAgo } from '../lib/pairing'
import { Link, navigate } from '../lib/router'
import { remoteJobPath } from '../lib/routes'
import { useToast } from '../lib/toast'

// How often the overview asks the other instances again. Their runs reach
// this one only by asking.
const REFRESH_MS = 15_000

/** How many of an instance's latest runs its card lists, as many as the Overview lists of this one. */
const RECENT = 5

/**
 * The jobs and latest runs of every instance paired with this one, a card per
 * instance laid out as this one's Overview lays out its own. A job there can be
 * started or stopped from here, and its name opens it to be edited. Without
 * another instance it draws `empty`.
 */
export function OtherInstances({ firstHue, empty = null }: { firstHue: number; empty?: ReactNode }) {
  const { t, lang } = useT()
  const [instances, load] = useOtherInstances()

  if (instances.length === 0) return empty
  return (
    <section className="flex flex-col gap-8" aria-label={t('instances.title')}>
      {instances.map((other, i) => {
        const kind = kindName(t, other.deployment)
        const note = instanceNote(other, t, lang)
        return (
          <Card key={other.id} title={other.name || kind} hint={i === 0 ? t('instances.hintOpen') : undefined} hueIndex={firstHue + i}>
            <div className="flex flex-col gap-3">
              {kind && other.name && <p className="text-subline text-stone-textMuted">{kind}</p>}
              {note && <p className="text-subline text-stone-textSub">{note}</p>}
              {other.state === 'ok' && (other.jobs ?? []).length === 0 && (
                <Empty art="jobs">{t('instances.noJobs')}</Empty>
              )}
              {other.state === 'ok' && (other.jobs ?? []).length > 0 && <Insides instance={other} onChanged={load} />}
            </div>
          </Card>
        )
      })}
    </section>
  )
}

/** Every instance paired with this one, asked for again every little while, and a way to ask at once. */
export function useOtherInstances(): [OtherInstance[], () => void] {
  const [instances, setInstances] = useState<OtherInstance[]>([])

  const load = useCallback(() => {
    api
      .instances()
      .then(setInstances)
      // An engine that cannot be paired has no such list, which is no error.
      .catch(() => setInstances([]))
  }, [])

  useEffect(() => {
    load()
    const id = window.setInterval(load, REFRESH_MS)
    return () => window.clearInterval(id)
  }, [load])

  return [instances, load]
}

/** Why an instance shows no jobs, or nothing while it shows them. */
export function instanceNote(other: OtherInstance, t: Translate, lang: string): string {
  if (other.state === 'approve') return t('instances.approve')
  if (other.state === 'waiting') return t('instances.waiting')
  if (other.state === 'away') return t('instances.away', { time: seenAgo(lang, other.lastSeen ?? 0) })
  if (other.state === 'error') return t('instances.error', { reason: other.error ?? '' })
  return ''
}

/**
 * An instance's jobs beside its latest runs, two groups lying on its card,
 * split as the Overview splits its own once the card is wide enough.
 */
function Insides({ instance, onChanged }: { instance: OtherInstance; onChanged: () => void }) {
  const { t } = useT()
  const jobs = instance.jobs ?? []
  const runs = latestRuns(jobs, RECENT)
  return (
    <div className="@container">
      <div className="grid grid-cols-1 items-start gap-8 @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @3xl:gap-6">
        <SubCard title={t('nav.jobs')}>
          <ul className="-mx-2 flex flex-col">
            {jobs.map((job) => (
              <OtherJob key={job.name} instance={instance} job={job} onChanged={onChanged} />
            ))}
          </ul>
        </SubCard>
        <div data-testid="instance-runs" className="flex min-w-0 flex-col">
          <SubCard title={t('activity.recent')}>
            {runs.length === 0 ? (
              <Empty art="history">{t('history.empty')}</Empty>
            ) : (
              <ul className="flex flex-col gap-3">
                {runs.map((r) => (
                  <RecentRun key={r.ID} run={r} />
                ))}
              </ul>
            )}
          </SubCard>
        </div>
      </div>
    </div>
  )
}

/**
 * One job of another instance: its name with when it ran last and runs next,
 * its status, Run now or Cancel, and More. A click anywhere else opens it to
 * be edited.
 */
function OtherJob({ instance, job, onChanged }: { instance: OtherInstance; job: Job; onChanged: () => void }) {
  const { t, locale } = useT()
  const narrow = useNarrow()
  const run = useRemoteRun(instance, job, onChanged)
  const status = jobStatus(job, { held: false, conflict: false, notes: false })
  const when = (at: string) => dayTime(at, locale, (p) => t('list.when', p))
  // The status of a job that ran fine is already the time of that run.
  const last = status !== 'last' && job.recent[0]
  const next = job.nextRun && !job.disabled ? job.nextRun : ''

  return (
    <li
      data-job={job.name}
      onClick={() => navigate(remoteJobPath(instance.id, job.name))}
      className="glim-row flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-2 rounded-control px-2 py-2 hover:bg-hover"
    >
      <span className="flex min-w-0 flex-1 basis-40 flex-col gap-0.5">
        <Link
          to={remoteJobPath(instance.id, job.name)}
          onClick={(e) => e.stopPropagation()}
          className="self-start rounded-control text-body font-semibold text-stone-text decoration-accent underline-offset-4 outline-none [overflow-wrap:anywhere] hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus-ring)"
        >
          {job.name}
        </Link>
        {(last || next) && (
          <span className="glim-num flex flex-wrap gap-x-3 text-subline text-stone-textSub">
            {last && <span>{t('jobs.lastRun', { when: when(last.Finished || last.Started) })}</span>}
            {next && <span>{t('jobs.fact.next', { when: when(next) })}</span>}
          </span>
        )}
      </span>
      <JobStatusLine job={job} status={status} />
      <span className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
        <Menu label={t('list.more')} labelKey="list.more" glyphOnly items={remoteMore(instance, job, t)} />
        <IconAction
          title={run.label}
          labelKey={run.labelKey}
          busy={run.busy}
          disabled={run.disabled}
          className={narrow ? 'glim-glyph-only' : ''}
          onClick={run.press}
        />
      </span>
    </li>
  )
}

/** The More menu of another instance's job: its own page, where it is edited. */
export function remoteMore(instance: OtherInstance, job: Job, t: Translate): MenuItem[] {
  return [{ label: t('job.edit'), labelKey: 'job.edit', onSelect: () => navigate(remoteJobPath(instance.id, job.name)) }]
}

/** Run now or Cancel for a job of another instance, asked for through this one. */
export function useRemoteRun(instance: OtherInstance, job: Job, onChanged: () => void) {
  const { t } = useT()
  const push = useToast()
  const [busy, setBusy] = useState(false)

  async function press() {
    setBusy(true)
    try {
      if (job.running) {
        await api.stopOnInstance(instance.id, job.id ?? job.name)
      } else {
        await api.runOnInstance(instance.id, job.id ?? job.name)
        push(t('instances.started', { job: job.name, name: instance.name }), 'success')
      }
      onChanged()
    } catch (e) {
      push((e as Error).message, 'fail')
    } finally {
      setBusy(false)
    }
  }

  const labelKey: TranslationKey = job.running ? 'jobs.cancelRun' : 'jobs.runNow'
  return { label: t(labelKey), labelKey, busy, disabled: busy || (job.disabled && !job.running), press: () => void press() }
}
