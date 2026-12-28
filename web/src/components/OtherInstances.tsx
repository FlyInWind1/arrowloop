import { componentText } from '@glimstone/core'
import { Collapsible } from '@glimstone/react/Collapsible'
import { InstanceCard, type InstanceFigure } from '@glimstone/react/InstanceCard'
import { InstanceGroup } from '@glimstone/react/InstanceGroup'
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react'

import { Dialog } from './Dialog'
import { IconAction } from './IconAction'
import { JobStatusLine } from './JobStatusLine'
import { LogoMono } from './LogoMono'
import { Menu, type MenuItem } from './Menu'
import { RecentRun } from './RecentRun'
import { Empty } from './Shell'
import { api, ApiError, type Job, type OtherInstance } from '../lib/api'
import { inRemoteWindow } from '../lib/base'
import { capitalized } from '../lib/capitalized'
import { dayTimeWithin } from '../lib/dayTime'
import { errorText } from '../lib/errorText'
import { Badge } from '../lib/glimstone/Badge'
import { Button } from '../lib/glimstone/Button'
import { InfoBubble } from '../lib/glimstone/InfoBubble'
import { SubCard } from '../lib/glimstone/SubCard'
import { useT, type Translate, type TranslationKey } from '../lib/i18n'
import { jobStatus, latestRuns } from '../lib/jobList'
import { useKeptSet } from '../lib/keptSet'
import { useLive } from '../lib/live'
import { useNarrow } from '../lib/narrow'
import { lastAndNext } from '../lib/overviewHead'
import { kindName, seenAgo } from '../lib/pairing'
import { Link, navigate } from '../lib/router'
import { remoteJobPath } from '../lib/routes'
import { storedOled } from '../lib/theme'
import { useToast } from '../lib/toast'
import { lookFragment } from '../lib/windowLook'

// How often the other instances are asked again. Their runs reach
// this one only by asking.
const REFRESH_MS = 15_000

/** How many of an instance's latest runs its window lists, as many as the Overview lists of this one. */
const RECENT = 5

/**
 * Every instance paired with this one on the instance card the sibling apps
 * stand theirs on. A narrow window gathers them in one card, a wide one stands
 * each on its own. Its jobs unfold on the card, and this
 * browser keeps which cards are unfolded. Open shows an instance's whole
 * interface in a window. Inside such a window, and for an instance that does
 * not answer, it shows the instance's jobs and latest runs instead, where a job can be
 * started or stopped and its name opens it to be edited. `lead` stands first
 * in the grid, also while no other instance is paired; without another
 * instance `empty` follows it.
 */
export function OtherInstances({ firstHue, empty = null, lead }: { firstHue: number; empty?: ReactNode; lead: ReactNode }) {
  const { t, lang } = useT()
  const text = componentText(lang).instanceCard
  const [instances, load] = useOtherInstances()
  const [opened, setOpened] = useState('')
  const [unfolded, toggle] = useKeptSet('arrowloop.unfoldedInstances')
  const next = useNextRunLine()
  const narrow = useNarrow()

  const open = instances.findIndex((other) => other.id === opened)
  return (
    <>
      <InstanceGroup title={t('nav.instances')} hint={instances.length > 0 ? t('instances.hintOpen') : undefined} sidebar={!narrow} hueIndex={firstHue}>
        {lead}
        {instances.map((other, i) => {
          const kind = kindName(t, other.deployment)
          const jobs = answeredJobs(other)
          return (
            <InstanceCard
              key={other.id}
              logo={<LogoMono className="h-full w-full" />}
              name={other.name || kind}
              // An unnamed instance already goes by its kind.
              eyebrow={other.name ? kind : undefined}
              system={other.system}
              badges={
                <>
                  <StateBadge state={other.state} />
                  {!narrow && i === 0 && <InfoBubble tip={t('instances.hintOpen')} />}
                </>
              }
              facts={[other.version, other.address]}
              figures={other.state === 'ok' ? jobFigures(other.jobs ?? [], t) : undefined}
              problem={other.state === 'error' ? instanceNote(other, t, lang) : undefined}
              note={other.state === 'error' ? undefined : instanceNote(other, t, lang) || next(other.jobs ?? [])}
              actions={other.state === 'locked' ? <SetPassword /> : undefined}
              onOpen={other.state === 'locked' ? undefined : () => setOpened(other.id)}
              opensWhole={narrow}
              text={text}
              hueIndex={firstHue + 1 + i}
            >
              {jobs.length > 0 && (
                // A press on a job leads to it, not into the instance.
                <div data-new="instance-jobs" className="al-instance-jobs" onClick={(e) => e.stopPropagation()}>
                  <Collapsible label={t('nav.jobs')} open={unfolded.has(other.id)} onOpenChange={() => toggle(other.id)}>
                    <JobRows instance={other} jobs={jobs} onChanged={load} />
                  </Collapsible>
                </div>
              )}
            </InstanceCard>
          )
        })}
      </InstanceGroup>
      {instances.length === 0 && empty}
      {open >= 0 &&
        (instances[open].state === 'ok' && !inRemoteWindow() ? (
          <RemoteWindow instance={instances[open]} onClose={() => setOpened('')} />
        ) : (
          <InstanceWindow instance={instances[open]} hueIndex={firstHue + 1 + open} onChanged={load} onClose={() => setOpened('')} />
        ))}
    </>
  )
}

/**
 * This instance on the card the others stand on, as BombVault and KnightLoader
 * lead their Instances page with their own: its name, the system it runs on,
 * its version and how many of its jobs run. Open leads to its jobs.
 */
export function ThisInstance({ hueIndex }: { hueIndex: number }) {
  const { t, lang } = useT()
  const { jobs } = useLive()
  const narrow = useNarrow()
  const next = useNextRunLine()
  const [self, setSelf] = useState<{ name: string; deployment: string; system: string; version: string }>()

  useEffect(() => {
    let live = true
    Promise.all([api.versions(), api.connect().catch(() => null)])
      .then(([v, group]) => {
        if (live) setSelf({ name: group?.name ?? '', deployment: v.deployment ?? '', system: v.system ?? '', version: v.arrowloop })
      })
      // Without its versions the card still stands, under its plain name.
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  const kind = kindName(t, self?.deployment ?? '')
  return (
    <InstanceCard
      logo={<LogoMono className="h-full w-full" />}
      name={self?.name || kind || t('pairing.thisInstance')}
      // An unnamed instance already goes by its kind.
      eyebrow={self?.name ? kind : undefined}
      system={self?.system}
      badges={self && <Badge tone="neutral">{t('pairing.thisInstance')}</Badge>}
      facts={[self?.version]}
      figures={jobFigures(jobs, t)}
      note={next(jobs)}
      onOpen={() => navigate('/jobs')}
      opensWhole={narrow}
      text={componentText(lang).instanceCard}
      hueIndex={hueIndex}
    />
  )
}

/** When the next of these jobs runs, as the Overview says it, or nothing while none is scheduled. */
function useNextRunLine(): (jobs: Job[]) => string {
  const { t, lang, locale } = useT()
  return (jobs) => {
    const { next } = lastAndNext(jobs)
    return next ? capitalized(t('jobs.fact.next', { when: dayTimeWithin(next, locale, (p) => t('list.when', p)) }), lang) : ''
  }
}

/** An instance's jobs and latest runs, or why it shows none, in the window its card opens. */
function InstanceWindow({
  instance,
  hueIndex,
  onChanged,
  onClose,
}: {
  instance: OtherInstance
  hueIndex: number
  onChanged: () => void
  onClose: () => void
}) {
  const { t, lang } = useT()
  const note = instanceNote(instance, t, lang)
  const jobs = instance.jobs ?? []
  return (
    <Dialog title={instance.name || kindName(t, instance.deployment)} hueIndex={hueIndex} width="widest" onClose={onClose}>
      <div className="flex flex-col gap-3">
        {note && <p className="text-subline text-stone-textSub">{note}</p>}
        {instance.state === 'ok' && jobs.length === 0 && <Empty art="jobs">{t('instances.noJobs')}</Empty>}
        {instance.state === 'ok' && jobs.length > 0 && <Insides instance={instance} onChanged={onChanged} />}
      </div>
    </Dialog>
  )
}

/**
 * What a window's frame may do. Without allow-same-origin the other instance's
 * page runs in an origin of its own and reaches nothing of this interface.
 */
const REMOTE_SANDBOX = 'allow-scripts allow-forms allow-downloads allow-popups'

/**
 * A phone's screen, so a phone's interface keeps the layout it has in the
 * hand, as tall as the page allows below the window's heading.
 */
const PHONE = { width: '390px', height: 'calc(100dvh - 8rem)', maxHeight: '844px' } as const

/**
 * Another instance's whole interface, as if the browser stood in front of it,
 * in a window as large as the page, a phone in one as large as its screen. The
 * instance is asked once first, so one that cannot be opened says why in the
 * window rather than in a frame.
 */
function RemoteWindow({ instance, onClose }: { instance: OtherInstance; onClose: () => void }) {
  const { t, lang } = useT()
  // Read once, so that a language picked meanwhile does not reload the window.
  const [look] = useState(() =>
    lookFragment({
      theme: document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark',
      oled: storedOled(),
      lang,
    }),
  )
  const [state, setState] = useState<{ src?: string; failure?: unknown }>({})

  useEffect(() => {
    let live = true
    api.openInstance(instance.id).then(
      (src) => live && setState({ src }),
      (failure: unknown) => live && setState({ failure }),
    )
    return () => {
      live = false
    }
  }, [instance.id])

  const name = instance.name || kindName(t, instance.deployment)
  const phone = instance.deployment === 'phone' || instance.deployment === 'android'
  return (
    <Dialog title={t('instances.remoteTitle', { name })} width={phone ? 'fit' : 'full'} framed closeOnBackdrop={false} onClose={onClose}>
      {state.failure !== undefined && <p className="text-subline text-stone-textSub">{openFailure(state.failure, t)}</p>}
      {needsPassword(state.failure) && (
        <div className="flex justify-end">
          <SetPassword />
        </div>
      )}
      {state.src && phone && <RemoteFrame name={name} src={state.src + look} className="max-w-full rounded-control border-0" style={PHONE} />}
      {state.src && !phone && <RemoteFrame name={name} src={state.src + look} className="min-h-0 w-full flex-1 rounded-control border-0" />}
    </Dialog>
  )
}

function RemoteFrame({ name, src, className, style }: { name: string; src: string; className: string; style?: CSSProperties }) {
  return <iframe title={name} src={src} sandbox={REMOTE_SANDBOX} referrerPolicy="no-referrer" className={className} style={style} />
}

/** Why another instance's interface did not open. */
function openFailure(failure: unknown, t: Translate): string {
  if (failure instanceof ApiError && failure.code === 'instanceTooOld') return t('instances.tooOld')
  if (needsPassword(failure)) return t('instances.needsSignin')
  return t('instances.error', { reason: failure instanceof Error ? failure.message : String(failure) })
}

/** Whether another instance keeps to itself because this one has no password. */
function needsPassword(failure: unknown): boolean {
  return failure instanceof ApiError && failure.code === 'instanceNeedsSignin'
}

/** Leads to where this instance gets the password another one asks for. */
export function SetPassword() {
  const { t } = useT()
  return (
    <Button
      label={t('signin.tile.password.add')}
      labelKey="signin.tile.password.add"
      onClick={() => navigate('/settings/security')}
    />
  )
}

/**
 * Whether the instance answers. One that does not is grey, since an instance
 * that is away is no fault, and an approval either way waits for somebody.
 */
function StateBadge({ state }: { state: OtherInstance['state'] }) {
  const { t } = useT()
  if (state === 'ok') return <Badge tone="ok">{t('relay.connected')}</Badge>
  if (state === 'approve' || state === 'waiting') return <Badge tone="warn">{t('pairing.pendingTitle')}</Badge>
  if (state === 'locked') return <Badge tone="warn">{t('instances.locked')}</Badge>
  return <Badge tone="neutral">{t('pairing.notReachable')}</Badge>
}

/** The jobs of an instance, none while it does not answer. */
function answeredJobs(other: OtherInstance): Job[] {
  return other.state === 'ok' ? (other.jobs ?? []) : []
}

function jobFigures(jobs: Job[], t: Translate): InstanceFigure[] {
  const running = jobs.filter((job) => job.running).length
  return [
    { value: String(jobs.length), label: t('nav.jobs') },
    { value: String(running), label: t('status.running') },
  ]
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
  if (other.state === 'locked') return t('instances.needsSignin')
  if (other.state === 'away') return t('instances.away', { time: seenAgo(lang, other.lastSeen ?? 0) })
  if (other.state === 'error') return t('instances.error', { reason: other.error ?? '' })
  return ''
}

/**
 * An instance's jobs beside its latest runs, two groups in its window, split
 * as the Overview splits its own once the window is wide enough.
 */
function Insides({ instance, onChanged }: { instance: OtherInstance; onChanged: () => void }) {
  const { t } = useT()
  const jobs = instance.jobs ?? []
  const runs = latestRuns(jobs, RECENT)
  return (
    <div className="@container">
      <div className="grid grid-cols-1 items-start gap-8 @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @3xl:gap-6">
        <SubCard title={t('nav.jobs')}>
          <JobRows instance={instance} jobs={jobs} onChanged={onChanged} />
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

function JobRows({ instance, jobs, onChanged }: { instance: OtherInstance; jobs: Job[]; onChanged: () => void }) {
  return (
    <ul className="-mx-2 flex flex-col">
      {jobs.map((job) => (
        <OtherJob key={job.name} instance={instance} job={job} onChanged={onChanged} />
      ))}
    </ul>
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
  const when = (at: string) => dayTimeWithin(at, locale, (p) => t('list.when', p))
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
      push(errorText(t, e), 'fail')
    } finally {
      setBusy(false)
    }
  }

  const labelKey: TranslationKey = job.running ? 'jobs.cancelRun' : 'jobs.runNow'
  return { label: t(labelKey), labelKey, busy, disabled: busy || (job.disabled && !job.running), press: () => void press() }
}
