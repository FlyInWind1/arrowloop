import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { componentText, groupRows, groupState, moveRows, type ListGroupText } from '@glimstone/core'
import { ListGroupHead } from '@glimstone/react/ListGroupHead'
import { ListTable, type ListColumn } from '@glimstone/react/ListTable'

import { Empty, Stack } from '../components/Shell'
import { IconAction } from '../components/IconAction'
import { Menu, type MenuEntry } from '../components/Menu'
import { useNarrow } from '../lib/narrow'
import { DirectionGlyph, DirectionMark } from '../components/Direction'
import { JobPlaces } from '../components/JobPlaces'
import { IconAdd, IconMoveDown, IconMoveUp, IconPencil, IconPlay, IconSchedules, IconTrash } from '../components/glyphs'
import { useConfigErrors } from '../components/JobEditor'
import { useJobMenu } from '../components/JobMenu'
import { PageAction, PageActions } from '../components/PageActions'
import { CardProgress } from '../components/JobProgress'
import { HeldBadge, JobStatusLine } from '../components/JobStatusLine'
import { RunLegend } from '@glimstone/react/RunLegend'
import { RunStrip } from '@glimstone/react/RunStrip'
import { remoteMore, useOtherInstances, useRemoteRun } from '../components/OtherInstances'
import { Card } from '../lib/glimstone/Card'
import { Badge } from '../lib/glimstone/Badge'
import { Button } from '../lib/glimstone/Button'
import { JobListNarrowed, JobListTools, SORT_NAME } from '../components/JobListTools'
import { useJobConfig } from './Editor'
import { useEngineSettings } from './settings/engineSettings'
import type { Finding } from '../lib/anomalies'
import { api, type Job, type OpenConflict, type OtherInstance, type Run, type RunEvent } from '../lib/api'
import { hueVars } from '../lib/appearance'
import { describeCadence, readCadence } from '../lib/cadence'
import { dayTime, dayTimeWithin } from '../lib/dayTime'
import { useReorder } from '../lib/dragLift'
import { sideName } from '../lib/entryLabel'
import { failureLine, sayFailure } from '../lib/failure'
import { unreachedLine } from '../lib/outOfReach'
import { useT } from '../lib/i18n'
import { own } from '../lib/own'
import { jobStatus } from '../lib/jobList'
import { byJobOrder, stepJob } from '../lib/jobOrder'
import { arrange, arrangedItems, headingOf, itemState, moveGroup, rowId, type Arranged, type JobGroup } from '../lib/jobGroups'
import { chosenColor } from '../lib/jobColor'
import { colorsInUse, filtering, listShown, NO_FILTER, passes, PLAIN_LOOK, readLook, type Facts, type ListLook } from '../lib/jobListView'
import { JobGroupWindow, newGroupId } from '../components/JobGroupWindow'
import { useJobView } from '../lib/jobView'
import { useKeptSet } from '../lib/keptSet'
import { useOpenJob } from '../lib/openJob'
import { usePlaces } from '../lib/places'
import { navigate } from '../lib/router'
import { remoteJobPath } from '../lib/routes'
import { anyStopped, jobRunMarks } from '../lib/runMarks'
import { useRunsText } from '../lib/runsText'
import { useStartStop } from '../lib/startStop'
import { nextRunLine } from '../lib/timeLeft'
import { useToast } from '../lib/toast'

/**
 * The jobs page: every job as a card of its own that opens its page, with its
 * status, Run now and a More menu with everything else the job's page offers,
 * or in the compact view as one row. Once another instance is connected the
 * jobs can also stand as one list under column heads, a section per instance.
 * Making a job is what the page is for, so it is the corner's action.
 *
 * The cards and rows stand in the engine's order, the jobs of a group under
 * its heading in the group's card. Holding the mouse button or a finger on a
 * job or a group's heading lifts it to be dragged, and Alt with an arrow key
 * or its menu moves it a place. The first move makes that
 * order the person's own. Filter and Sort above them narrow and order the
 * list for this browser, and while either is on a held job says why it stays
 * put rather than lifting, since a move could not keep its place.
 */
export function Jobs({
  jobs,
  findings,
  progress,
  speeds = {},
  conflicts = [],
  onSaved,
}: {
  jobs: Job[]
  /** The open findings, which decide a held job's status. */
  findings: Finding[]
  progress: Record<string, RunEvent>
  /** The bytes a second each running job moves. */
  speeds?: Record<string, number>
  /** The conflicts waiting for an answer, across every job. */
  conflicts?: Pick<OpenConflict, 'job'>[]
  onSaved: () => void
}) {
  const { t, lang } = useT()
  const runsText = useRunsText()
  const push = useToast()
  const config = useJobConfig(onSaved)
  useConfigErrors(config)
  const menu = useJobMenu(config)
  const conflicted = useMemo(() => new Set(conflicts.map((c) => c.job)), [conflicts])
  const [instances, reloadInstances] = useOtherInstances()
  const connected = instances.filter((other) => other.state === 'ok')
  // The list by instance only adds something once there are two to group by.
  const [view] = useJobView(connected.length > 0)
  const listed = view === 'list'

  // A moved job keeps its new place while the engine writes the order, and
  // until the job list it then sends has it there too.
  const [order, setOrder] = useState<string[] | null>(null)
  const writing = useRef(false)
  useEffect(() => {
    if (!writing.current) setOrder(null)
  }, [jobs])
  const shown = useMemo(() => {
    if (!order) return jobs
    const rank = byJobOrder(order)
    return [...jobs].sort((a, b) => rank(a.name, b.name))
  }, [jobs, order])
  const list = useRef<HTMLUListElement>(null)
  const [moved, setMoved] = useState('')

  // A job's group and the groups' order as the file has them, or as a drop
  // left them until the file that comes back has them too.
  const [regrouped, setRegrouped] = useState<JobGroup[] | null>(null)
  const groups = regrouped ?? config.groups
  const [filed, setFiled] = useState<Record<string, string> | null>(null)
  useEffect(() => {
    if (writing.current) return
    setFiled(null)
    setRegrouped(null)
  }, [config.jobs])
  const settings = useMemo(() => new Map((config.jobs ?? []).map((j) => [j.name ?? '', j])), [config.jobs])
  const arranged = useMemo(
    () => arrange(shown.map((j) => ({ name: j.name, group: filed?.[j.name] ?? settings.get(j.name)?.group })), groups),
    [shown, filed, settings, groups],
  )
  const [look, setLook] = useListLook()
  const narrowed = filtering(look.filter)
  const locked = narrowed || look.sort !== 'manual'
  const facts = useMemo(
    () =>
      new Map<string, Facts>(
        shown.map((j) => [
          j.name,
          {
            lastRun: j.recent[0]?.Finished ?? j.lastSuccess,
            nextRun: j.disabled ? undefined : j.nextRun,
            created: settings.get(j.name)?.created,
            color: settings.get(j.name)?.color,
          },
        ]),
      ),
    [shown, settings],
  )
  const worn = useMemo(() => colorsInUse([...(config.jobs ?? []).map((j) => j.color), ...groups.map((g) => g.color)]), [config.jobs, groups])
  const showing = useMemo(() => listShown(arranged, facts, look.filter, look.sort, lang), [arranged, facts, look, lang])
  const [folded, setFolded] = useKeptSet('arrowloop.foldedGroups')
  // A group's heading carries its jobs, so they leave the list while it is held.
  const [carried, setCarried] = useState<string | null>(null)
  const hidden = carried ? new Set([...folded, carried]) : folded
  const rows = groupRows(arrangedItems(showing), showing.groups.map((g) => g.group), hidden)
  const ids = rows.map(rowId)

  // A move in a sorted or filtered list would have no place to keep, so it is
  // refused with what to change instead.
  function lockedWhy(): string {
    const why: string[] = []
    if (look.sort !== 'manual') {
      why.push(t('jobs.sortedNoDrag', { order: t(SORT_NAME[look.sort]), manual: t('jobs.sort.manual'), sort: t('list.sort') }))
    }
    if (narrowed) why.push(t('jobs.filteredNoDrag', { showAll: t('list.showAll') }))
    return why.join(' ')
  }

  // A move is only possible in the plain list, where the rows are every job's.
  function place(next: string[], id: string) {
    const moved = moveRows(rows, ids.indexOf(id), next.indexOf(id), arrangedItems(arranged), groups, hidden)
    void write(moved.groups, moved.places.map((p) => ({ job: p.id, group: p.group })))
  }

  // Where every job stands with the groups in this order, each in its own group.
  function placesIn(order: readonly JobGroup[]) {
    return groupRows(arrangedItems(arranged), order, new Set()).flatMap((row) => (row.kind === 'item' ? [{ job: row.id, group: row.group }] : []))
  }

  async function write(nextGroups: JobGroup[], placed: { job: string; group: string }[]) {
    setOrder(placed.map((p) => p.job))
    setFiled(Object.fromEntries(placed.map((p) => [p.job, p.group])))
    setRegrouped(nextGroups)
    writing.current = true
    // Without groups a move is only a new order, which writes nothing else.
    const ok = groups.length > 0 ? await config.regroup(nextGroups, placed) : await config.reorder(placed.map((p) => p.job))
    writing.current = false
    if (!ok) {
      setOrder(null)
      setFiled(null)
      setRegrouped(null)
    }
  }

  const drag = useReorder(ids, list, 'data-job', (next) => place(next, drag.held ?? ''), {
    holdMouse: true,
    holds: (id) => headingOf(id) !== undefined,
    // A folded group opens for a job that rests under its heading, so the job
    // can be let go among the group's jobs.
    onRest: (holder) => {
      const group = headingOf(holder)
      if (group !== undefined && folded.has(group)) setFolded(group)
    },
    locked: locked ? () => push(lockedWhy(), 'warn') : undefined,
  })
  useEffect(() => setCarried((drag.held && headingOf(drag.held)) ?? null), [drag.held])

  // Moves a job a place, into the group next to it or out of it, and says
  // where it went. The focus goes back to the same control once the
  // list is drawn in its new order.
  function stepTo(name: string, by: -1 | 1, which?: string | null) {
    const next = stepJob(ids, name, by)
    if (next.join('\n') === ids.join('\n')) return
    place(next, name)
    setMoved(t('jobs.moved', { job: name, place: next.filter((id) => headingOf(id) === undefined).indexOf(name) + 1 }))
    if (!which) return
    requestAnimationFrame(() => {
      const row = [...(list.current?.querySelectorAll<HTMLElement>('[data-job]') ?? [])].find((r) => r.dataset.job === name)
      row?.querySelector<HTMLElement>(`[data-focus="${which}"]`)?.focus()
    })
  }

  // Alt and an arrow key on a job's name or a group's heading.
  function step(e: KeyboardEvent<HTMLElement>, id: string) {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    e.preventDefault()
    if (locked) {
      push(lockedWhy(), 'warn')
      return
    }
    const by = e.key === 'ArrowUp' ? -1 : 1
    const group = headingOf(id)
    if (group !== undefined) shiftGroup(group, by)
    else stepTo(id, by, (e.target as HTMLElement).closest('[data-focus]')?.getAttribute('data-focus'))
  }

  function shiftGroup(id: string, by: -1 | 1) {
    const next = moveGroup(groups, id, by)
    if (next.every((g, i) => g.id === groups[i]?.id)) return
    void write(next, placesIn(next))
    setMoved(t('groups.moved', { group: groups.find((g) => g.id === id)?.name ?? '', place: next.findIndex((g) => g.id === id) + 1 }))
  }

  // The two moves at the end of a job's menu, for those who use neither a
  // mouse nor the keys.
  function moves(at: { first: boolean; last: boolean }, act: (by: -1 | 1) => void): MenuEntry[] {
    const tip = locked ? lockedWhy() : undefined
    return [
      { label: t('jobs.moveUp'), labelKey: 'jobs.moveUp', disabled: locked || at.first, tip, onSelect: () => act(-1) },
      { label: t('jobs.moveDown'), labelKey: 'jobs.moveDown', disabled: locked || at.last, tip, onSelect: () => act(1) },
    ]
  }

  // Entries in the configuration the engine does not run, such as a job saved
  // with a side still empty, are listed so they can be finished.
  const drafts = (config.jobs ?? [])
    .map((job, at) => ({ job, at }))
    .filter(({ job, at }) => !jobs.some((j) => j.name === job.name) && at !== menu.editing)

  const nothing = jobs.length === 0 && drafts.length === 0
  // Paused jobs and drafts stay out of "run all", as they would on a schedule.
  const ready = jobs.filter((j) => !j.disabled && !j.running && j.left && j.right)
  const engine = useEngineSettings()
  const paused = !!engine.draft.pauseAutomatic
  const running = jobs.filter((j) => j.running)

  // The engine starts and stops one job at a time, so every job is asked on
  // its own and one refusal leaves the others going. A run waiting for a slot
  // is announced only once it has one, so the jobs are asked for again here.
  function everyJob(names: string[], act: (name: string) => Promise<unknown>) {
    void Promise.allSettled(names.map((name) => act(name))).then((answers) => {
      onSaved()
      const refused = answers.find((a): a is PromiseRejectedResult => a.status === 'rejected')
      if (refused) push((refused.reason as Error).message, 'fail')
    })
  }

  // The group in the window, new or to change.
  const [editing, setEditing] = useState<JobGroup | null>(null)

  const confirmWords = useMemo(() => componentText(lang).confirmButton, [lang])

  function saveGroup(group: JobGroup) {
    const next = groups.some((g) => g.id === group.id) ? groups.map((g) => (g.id === group.id ? group : g)) : [...groups, group]
    void config.regroup(next, placesIn(groups)).then((ok) => ok && setEditing(null))
  }

  function deleteGroup(group: JobGroup) {
    const placed = placesIn(groups).map((p) => (p.group === group.id ? { ...p, group: '' } : p))
    void config.regroup(
      groups.filter((g) => g.id !== group.id),
      placed,
    )
  }

  function runGroup(group: JobGroup) {
    api.runGroup(group.id).then(onSaved, (e: Error) => push(e.message, 'fail'))
  }

  const draftsShown = narrowed ? drafts.filter(({ job }) => passes(job.name ?? '', job.color, look.filter, lang)) : drafts
  const hidesAll = narrowed && showing.loose.length === 0 && showing.groups.length === 0 && draftsShown.length === 0
  const draftCards = draftsShown.map(({ job, at }, i) => (
    <DraftCard key={`draft-${at}`} name={job.name || t('edit.unnamed')} hueIndex={shown.length + i} onOpen={() => menu.edit(at, false)} />
  ))

  const groupText: ListGroupText = {
    fold: (group, isFolded) => t(isFolded ? 'groups.unfold' : 'groups.fold', { group }),
    state: (s) =>
      s.state === 'empty'
        ? t('groups.emptyCard')
        : t(s.state === 'running' ? 'groups.running' : s.state === 'failed' ? 'groups.failed' : 'groups.fine', { fine: s.fine, total: s.total }),
  }

  // A group's heading stands among the jobs as one of the list's items, and
  // the jobs below it up to the next heading are its own.
  const drawn: ReactNode[] = []
  let under: Arranged['groups'][number] | undefined
  drag.order.forEach((id, at) => {
    const heading = headingOf(id)
    if (heading === undefined) {
      drawn.push(jobItem(id, at, under?.group))
      return
    }
    under = arranged.groups.find((g) => g.group.id === heading)
    if (under) drawn.push(groupHead(under, at))
  })

  function groupHead({ group, jobs: inGroup }: Arranged['groups'][number], at: number) {
    const id = `group:${group.id}`
    const states = shown
      .filter((j) => inGroup.includes(j.name))
      .map((j) => itemState(jobStatus(j, { held: findings.some((f) => f.held && f.job === j.name), conflict: conflicted.has(j.name), notes: false })))
    const state = groupState(states)
    const rank = groups.findIndex((g) => g.id === group.id)
    const shift = (by: -1 | 1) => (locked ? push(lockedWhy(), 'warn') : shiftGroup(group.id, by))
    return (
      <ListGroupHead
        key={id}
        data-job={id}
        name={group.name}
        items={states}
        folded={folded.has(group.id)}
        onFold={() => setFolded(group.id)}
        hue={group.color}
        place={at}
        text={groupText}
        action={{
          label: t('groups.run'),
          labelKey: 'groups.run',
          glyph: <IconPlay />,
          disabled: state.total === 0 || state.state === 'running',
          onClick: () => runGroup(group),
        }}
        menu={{
          label: t('list.more'),
          items: [
            { label: t('groups.edit'), glyph: <IconPencil />, onSelect: () => setEditing(group) },
            { label: t('groups.delete'), glyph: <IconTrash />, ask: { verb: 'delete', text: confirmWords }, onSelect: () => deleteGroup(group) },
            { label: t('jobs.moveUp'), glyph: <IconMoveUp />, disabled: rank === 0, onSelect: () => shift(-1) },
            { label: t('jobs.moveDown'), glyph: <IconMoveDown />, disabled: rank === groups.length - 1, onSelect: () => shift(1) },
          ],
        }}
        onPointerDown={(e) => ownPress(e) && drag.press(e, id)}
        onKeyDown={(e) => step(e, id)}
        className={`select-none [-webkit-touch-callout:none] ${drag.look(id)}`}
      />
    )
  }

  function jobItem(name: string, at: number, group?: JobGroup) {
    const j = shown.find((job) => job.name === name)
    if (!j) return null
    const slot = ids.indexOf(name)
    const props: JobItemProps = {
      job: j,
      hueIndex: at,
      own: chosenColor(settings.get(name)?.color) ?? chosenColor(group?.color),
      held: findings.find((f) => f.held && f.job === name),
      note: findings.find((f) => !f.held && f.job === name),
      conflict: conflicted.has(name),
      event: own(progress, name),
      speed: own(speeds, name),
      onAnswered: onSaved,
      more: [...menu.more(j), ...moves({ first: slot === 0, last: slot === ids.length - 1 }, (by) => stepTo(name, by))],
      look: drag.look(name),
      onGrab: (e) => ownPress(e) && drag.press(e, name),
      onStep: (e) => step(e, name),
      endsDrag: drag.endsDrag,
      inGroup: !!group,
    }
    return view === 'compact' ? <JobRow key={name} {...props} /> : <JobCard key={name} {...props} />
  }

  return (
    <Stack>
      {nothing ? (
        <Card title={t('nav.jobs')} hueIndex={0}>
          <Empty art="jobs">{t('jobs.none')}</Empty>
        </Card>
      ) : listed ? (
        <>
          <JobList
            jobs={shown}
            instances={connected}
            findings={findings}
            conflicted={conflicted}
            progress={progress}
            more={menu.more}
            onAnswered={onSaved}
            onRemoteChanged={reloadInstances}
          />
          {draftCards.length > 0 && <ul className="flex flex-col gap-8">{draftCards}</ul>}
        </>
      ) : (
        <>
          <JobListNarrowed look={look} onChange={setLook} />
          {hidesAll && (
            <Card title={t('nav.jobs')} hueIndex={0}>
              <Empty art="jobs">{t('list.noneShown')}</Empty>
              <div className="glim-empty-foot">
                <Button label={t('list.showAll')} labelKey="list.showAll" tone="subtle" onClick={() => setLook({ ...look, filter: NO_FILTER })} />
              </div>
            </Card>
          )}
          {/* The list is the cards' offsetParent, which a drag measures in. Cards
              and rows alike are as wide as the list, so they tremble as rows.
              Once there is a group, GlimStone's grouped list spaces the items
              and draws each group's card under its heading and jobs. */}
          <ul
            ref={list}
            className={`glim-drag-rows relative ${groups.length > 0 ? 'glim-list-groups' : `flex flex-col ${view === 'compact' ? 'gap-2' : 'gap-8'}`}`}
          >
            {drawn}
            {draftCards}
          </ul>
          {shown.length > 0 && !hidesAll && (
            <div className="hidden px-2 sm:block">
              <RunLegend stopped={anyStopped(shown)} text={runsText} />
            </div>
          )}
          <span className="sr-only" aria-live="polite">
            {moved}
          </span>
        </>
      )}

      {menu.windows}
      {editing && (
        <JobGroupWindow
          group={editing}
          taken={groups.filter((g) => g.id !== editing.id).map((g) => g.name)}
          onSave={saveGroup}
          onClose={() => setEditing(null)}
        />
      )}

      <PageActions>
        {!nothing && !listed && <JobListTools look={look} colors={worn} onChange={setLook} />}
        <Menu
          label={t('list.more')}
          labelKey="list.more"
          corner
          items={[
            {
              label: t('groups.add'),
              labelKey: 'groups.add',
              disabled: !config.jobs,
              onSelect: () => setEditing({ id: newGroupId(), name: '' }),
            },
            {
              label: t('jobs.runAll'),
              labelKey: 'jobs.runAll',
              disabled: ready.length === 0,
              onSelect: () => everyJob(ready.map((j) => j.name), api.run),
            },
            {
              label: t('jobs.stopAll'),
              labelKey: 'jobs.stopAll',
              disabled: running.length === 0,
              onSelect: () => everyJob(running.map((j) => j.name), api.stopJob),
            },
            {
              label: t(paused ? 'automatic.resume' : 'automatic.pause'),
              labelKey: paused ? 'automatic.resume' : 'automatic.pause',
              disabled: !engine.loaded,
              onSelect: () => engine.patch({ pauseAutomatic: paused ? undefined : true }),
            },
          ]}
        />
        <span data-new="new-job-short" className="flex">
          <PageAction
            primary
            label={t('edit.add')}
            labelKey="edit.add"
            glyph={<IconAdd />}
            disabled={!config.jobs}
            onClick={() => {
              const at = config.add()
              if (at !== null) menu.edit(at, true)
            }}
          />
        </span>
      </PageActions>
    </Stack>
  )
}

// A click on something inside the card that acts by itself must not open the card.
function keepInCard(e: MouseEvent) {
  e.stopPropagation()
}

/** Whether a press on an item is the item's own rather than one of a control inside it, which a drag must leave alone. */
function ownPress(e: PointerEvent<HTMLElement>): boolean {
  return !(e.target as HTMLElement).closest('button, a, input, select, textarea, [role="menuitem"]')
}

/** What a card and a compact row both show and do. */
type JobItemProps = {
  job: Job
  hueIndex: number
  /** The hue variables of a colour somebody chose for the job or its group, which shows with the rainbow off too. */
  own?: CSSProperties
  /** The finding that holds the job, if a brake does. */
  held?: Finding
  /** A finding about the job that does not hold it. */
  note?: Finding
  /** Whether a conflict of this job waits for an answer. */
  conflict: boolean
  event?: RunEvent
  /** The bytes a second its run moves. */
  speed?: number
  /** Asks for the jobs again once the engine has answered Run now or Cancel. */
  onAnswered: () => void
  /** Everything the job offers besides Run now, Pause first. */
  more: MenuEntry[]
  /** The drag class: lifted, landing, making room or none. */
  look: string
  /** A press on the job, which becomes a drag once held. */
  onGrab: (e: PointerEvent<HTMLElement>) => void
  /** A key on the job's name, which may move the job. */
  onStep: (e: KeyboardEvent<HTMLElement>) => void
  /** Whether a click is the release of a drag rather than one on the job. */
  endsDrag: (e: { detail: number }) => boolean
  /** Whether the job stands in a group's card, whose notch already names the group. */
  inGroup?: boolean
}

/** More, and Run now or Cancel beside it, which every job's card and row keep in view. */
function JobButtons({
  job,
  more,
  onAnswered,
  narrow = false,
  strip,
}: {
  job: Job
  more: MenuEntry[]
  onAnswered: () => void
  narrow?: boolean
  /** The job's last runs, which stand just before More. */
  strip?: ReactNode
}) {
  const { t } = useT()
  const startStop = useStartStop(job, onAnswered)
  return (
    <span data-testid="job-actions" className="flex shrink-0 items-center gap-1.5" onClick={keepInCard}>
      {strip && <span className="me-2.5 hidden sm:flex">{strip}</span>}
      <span data-new="job-more" className="flex">
        <Menu label={t('list.more')} labelKey="list.more" items={more} glyphOnly />
      </span>
      <IconAction
        title={startStop.label}
        labelKey={startStop.labelKey}
        hint={startStop.hint}
        disabled={startStop.disabled}
        className={narrow ? 'glim-glyph-only' : ''}
        onClick={startStop.press}
      />
    </span>
  )
}

/**
 * One job as a card that opens its page wherever it is clicked: its name in
 * the notch, or above its sides inside a group's card, the tile of its
 * direction, what it joins and when it runs on one line, its status, Run now
 * with More beside it, and its last runs at the end. A narrow window stacks it
 * as the phone app does.
 */
function JobCard({ job, hueIndex, own, held, note, conflict, event, speed, onAnswered, more, look, onGrab, onStep, endsDrag, inGroup }: JobItemProps) {
  const { t, locale } = useT()
  const runsText = useRunsText()
  const open = useOpenJob()
  const { drives } = usePlaces()
  const status = jobStatus(job, { held: !!held, conflict, notes: !!note })
  const cadence = readCadence(job.schedule ?? '', !!job.watch)
  const next = nextRunLine(job, (at) => dayTimeWithin(at, locale, (p) => t('list.when', p)), t, locale)
  const narrow = useNarrow()
  const strip = <RunStrip runs={jobRunMarks(job, !!held)} text={runsText} />
  const standing = <JobStatusLine job={job} status={status} heldFinding={held?.id} noteFinding={note?.id} event={narrow ? undefined : event} />
  const cadenceText = t('jobs.runs', { cadence: describeCadence(cadence, t) })

  // What the job joins on the left, and on the right its status before its
  // buttons. Where the window is too narrow for both, the right block moves
  // under the left one.
  const across = (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <span className="flex min-w-0 flex-1 basis-72 items-center gap-4">
        <span className="glim-row-glyph flex h-9 w-9 shrink-0 items-center justify-center rounded-control [&_svg]:h-5 [&_svg]:w-5">
          <DirectionGlyph direction={job.direction} flowing={job.running} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-subline text-stone-textSub">
          {inGroup && <span className="min-w-0 truncate text-body font-medium text-stone-text">{job.name}</span>}
          {/* The sides and the facts share one line and wrap as one. */}
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            {/* Left and right keep their places in every language, so the
                arrow between them points the way its name says. */}
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 [direction:ltr]">
              <span className="min-w-0 [overflow-wrap:anywhere] rtl:[direction:rtl]">{sideName(job.left, drives)}</span>
              <DirectionMark direction={job.direction} />
              <span className="min-w-0 [overflow-wrap:anywhere] rtl:[direction:rtl]">{sideName(job.right, drives)}</span>
            </span>
            <Fact>
              <span data-new={cadence.kind === 'none' ? 'manual-name' : undefined}>{cadenceText}</span>
            </Fact>
            {next && <Fact>{next}</Fact>}
            <HeldBadge job={job} />
            {job.minAgeDays ? <Fact>{t('jobs.fact.minAge', { days: job.minAgeDays })}</Fact> : null}
          </span>
          {status === 'failed' && <FailedBecause run={job.recent[0]} job={job} />}
        </span>
      </span>
      <span className="ms-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-x-4 gap-y-2">
        <span data-testid="job-status" className="flex justify-end">
          {standing}
        </span>
        <JobButtons job={job} more={more} onAnswered={onAnswered} strip={strip} />
      </span>
    </div>
  )

  const stacked = (
    <div className="flex flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-2">
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-title font-semibold leading-snug">{job.name}</span>
          <span data-testid="job-status" className="flex max-w-[60%] shrink-0 justify-end">
            {standing}
          </span>
        </span>
        <span className="flex items-start gap-3">
          <span className="min-w-0 flex-1">{status === 'failed' && <FailedBecause run={job.recent[0]} job={job} wraps />}</span>
          {strip}
        </span>
      </div>
      <JobPlaces job={job} />
      {status === 'running' && <CardProgress event={event} speed={speed} waiting={t(job.queued ? 'progress.queued' : 'progress.opening')} />}
      <div data-testid="job-times" className="flex gap-2 text-subline text-stone-textMuted">
        <IconSchedules className="mt-0.5 h-4 w-4 shrink-0" />
        <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <span>{cadenceText}</span>
          {next && <span>{next}</span>}
          {job.minAgeDays ? <span>{t('jobs.fact.minAge', { days: job.minAgeDays })}</span> : null}
          <HeldBadge job={job} />
        </span>
      </div>
      <span className="flex justify-end">
        <JobButtons job={job} more={more} onAnswered={onAnswered} />
      </span>
    </div>
  )

  return (
    <li
      data-testid="job-row"
      data-job={job.name}
      data-new-way="/jobs/:name"
      onPointerDown={onGrab}
      onClick={(e) => endsDrag(e) || open(job.name)}
      onKeyDown={onStep}
      style={own}
      className={`relative cursor-pointer select-none [-webkit-touch-callout:none] ${inGroup ? 'glim-list-group-item' : 'rounded-card'} ${own ? 'glim-hue-own' : ''} ${look}`}
    >
      <CardName name={job.name} />
      <Card title={inGroup || narrow ? undefined : job.name} hueIndex={own ? undefined : hueIndex}>
        {narrow ? stacked : across}
      </Card>
    </li>
  )
}

/**
 * One job on one line: its name, its status, its last run, Run now with More
 * beside it, and its last runs at the end. On a phone the status goes under
 * the name and Run now shows its glyph, so the name keeps its room. A click
 * anywhere else opens the job, as on the card.
 */
function JobRow({ job, hueIndex, own, held, note, conflict, event, onAnswered, more, look, onGrab, onStep, endsDrag, inGroup }: JobItemProps) {
  const { t, locale } = useT()
  const runsText = useRunsText()
  const open = useOpenJob()
  const narrow = useNarrow()
  const status = jobStatus(job, { held: !!held, conflict, notes: !!note })
  // The status of a job that ran fine is already the time of that run.
  const last = status !== 'last' && job.recent[0]
  const card = 'glim-card glim-hue relative flex cursor-pointer items-center gap-3 py-2 ps-3 pe-3 transition-colors hover:bg-hover'
  const row = (
    <>
      <CardName name={job.name} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-3">
        <span className="flex min-w-0 flex-col sm:flex-1">
          <span className="min-w-0 truncate text-body font-medium">{job.name}</span>
          {status === 'failed' && <FailedBecause run={job.recent[0]} job={job} />}
        </span>
        <span data-testid="job-status" className="flex shrink-0 sm:justify-end">
          <JobStatusLine job={job} status={status} heldFinding={held?.id} noteFinding={note?.id} event={event} />
        </span>
      </span>
      {last && (
        <span className="glim-num hidden shrink-0 whitespace-nowrap text-subline text-stone-textSub sm:inline">
          {t('jobs.lastRun', { when: dayTimeWithin(last.Finished, locale, (p) => t('list.when', p)) })}
        </span>
      )}
      <JobButtons job={job} more={more} onAnswered={onAnswered} narrow={narrow} strip={<RunStrip runs={jobRunMarks(job, !!held)} text={runsText} />} />
    </>
  )

  // In a group the item is a piece of the group's card, and the row a card on it.
  return (
    <li
      data-testid="job-row"
      data-job={job.name}
      data-new-way="/jobs/:name"
      onPointerDown={onGrab}
      onClick={(e) => endsDrag(e) || open(job.name)}
      onKeyDown={onStep}
      style={own ?? (hueVars(hueIndex) as CSSProperties)}
      className={`${inGroup ? 'glim-list-group-item' : card} ${own ? 'glim-hue-own' : ''} select-none [-webkit-touch-callout:none] ${look}`}
    >
      {inGroup ? <div className={card}>{row}</div> : row}
    </li>
  )
}

const ARROW: Record<Job['direction'], string> = { both: '⇄', leftToRight: '→', rightToLeft: '←' }

/** One row of the list by instance. The fields a column shows are text, so the list sorts, filters and searches them. */
type Line = {
  key: string
  instance: string
  name: string
  way: string
  schedule: string
  next: string
  last: string
  job: Job
  /** The instance the job runs on, where it is not this one. */
  other?: OtherInstance
}

/**
 * Every job of this instance and of the connected ones as one list under
 * column heads: the job with what it joins, its schedule with its next run and
 * how its last run went, a section per instance. A double click or Enter opens
 * a job; its name is a link as well.
 */
function JobList({
  jobs,
  instances,
  findings,
  conflicted,
  progress,
  more,
  onAnswered,
  onRemoteChanged,
}: {
  jobs: Job[]
  instances: OtherInstance[]
  findings: Finding[]
  conflicted: ReadonlySet<string>
  progress: Record<string, RunEvent>
  more: (job: Job) => MenuEntry[]
  onAnswered: () => void
  onRemoteChanged: () => void
}) {
  const { t, locale } = useT()
  const { drives } = usePlaces()
  const open = useOpenJob()
  const line = (job: Job, instance: string, other?: OtherInstance): Line => {
    const finished = job.recent[0]?.Finished
    return {
      key: `${other?.id ?? ''}/${job.name}`,
      instance,
      name: job.name,
      way: `${sideName(job.left, drives)} ${ARROW[job.direction]} ${sideName(job.right, drives)}`,
      schedule: describeCadence(readCadence(job.schedule ?? '', !!job.watch), t),
      next: job.nextRun && !job.disabled ? t('jobs.fact.next', { when: dayTimeWithin(job.nextRun, locale, (p) => t('list.when', p)) }) : '',
      last: finished ? dayTime(finished, locale, (p) => t('list.when', p)) : '',
      job,
      other,
    }
  }
  const lines = [
    ...jobs.map((job) => line(job, t('pairing.thisInstance'))),
    ...instances.flatMap((other) => (other.jobs ?? []).map((job) => line(job, other.name || other.id, other))),
  ]
  const columns: ListColumn[] = [
    { key: 'name', label: t('list.head.job'), sub: 'way' },
    { key: 'schedule', label: t('edit.schedule'), sub: 'next' },
    { key: 'last', label: t('list.head.lastRun') },
    { key: 'actions', label: '', end: true },
  ]
  const openLine = (row: Line) => (row.other ? navigate(remoteJobPath(row.other.id, row.name)) : open(row.name))

  function cell(row: Line, column: ListColumn): ReactNode {
    if (column.key === 'name') return <span className="font-medium text-stone-text">{row.name}</span>
    if (column.key === 'schedule' && row.job.held) {
      return (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {row.schedule}
          <HeldBadge job={row.job} />
        </span>
      )
    }
    if (column.key === 'last') {
      const held = row.other ? undefined : findings.find((f) => f.held && f.job === row.name)
      const note = row.other ? undefined : findings.find((f) => !f.held && f.job === row.name)
      const status = jobStatus(row.job, { held: !!held, conflict: !row.other && conflicted.has(row.name), notes: !!note })
      return <JobStatusLine job={row.job} status={status} heldFinding={held?.id} noteFinding={note?.id} event={row.other ? undefined : own(progress, row.name)} />
    }
    if (column.key === 'actions') {
      return row.other ? (
        <RemoteButtons instance={row.other} job={row.job} onChanged={onRemoteChanged} />
      ) : (
        <JobButtons job={row.job} more={more(row.job)} onAnswered={onAnswered} />
      )
    }
    return undefined
  }

  return (
    <Card title={t('nav.jobs')} hueIndex={0}>
      {/* Enter on a row's button presses that button and must not open the row as well. */}
      <div data-testid="job-list" className="-mx-2" onKeyDown={(e) => (e.target as HTMLElement).closest('button') && e.stopPropagation()}>
        <ListTable<Line>
          label={t('nav.jobs')}
          columns={columns}
          rows={lines}
          rowKey={(row) => row.key}
          search={['name', 'schedule']}
          section={(row) => row.instance}
          text={{
            search: t('list.search'),
            hint: [t('list.tip.sort'), t('list.tip.search')].join(' '),
            noMatch: t('list.noneShown'),
            filterOf: (name) => t('list.filterBy', { name }),
          }}
          cell={cell}
          onOpen={openLine}
        />
      </div>
    </Card>
  )
}

/** More and Run now or Cancel for a job of another instance, in the list by instance. */
function RemoteButtons({ instance, job, onChanged }: { instance: OtherInstance; job: Job; onChanged: () => void }) {
  const { t } = useT()
  const run = useRemoteRun(instance, job, onChanged)
  return (
    <span data-testid="job-actions" className="flex shrink-0 items-center gap-1.5" onClick={keepInCard}>
      <Menu label={t('list.more')} labelKey="list.more" glyphOnly items={remoteMore(instance, job, t)} />
      <IconAction title={run.label} labelKey={run.labelKey} busy={run.busy} disabled={run.disabled} onClick={run.press} />
    </span>
  )
}

/**
 * Why the job's last run failed, cut to one line, with the whole sentence and
 * the engine's words after it on hover.
 */
function FailedBecause({ run, job, wraps }: { run: Run; job: Job; wraps?: boolean }) {
  const { t, lang } = useT()
  const unreached = unreachedLine(run, job.left, job.right, t)
  const why = unreached ?? failureLine(run.Err, run.Failure, t, lang)
  const { said, engine } = unreached ? { said: unreached, engine: undefined } : sayFailure(run.Err, run.Failure, t, lang)
  return (
    <span
      data-testid="job-failure"
      data-tip={engine ? `${said} ${engine}` : said}
      className={`min-w-0 text-subline text-statusFail ${wraps ? 'line-clamp-3' : 'truncate'}`}
    >
      {why}
    </span>
  )
}

/** One fact after the sides, set off from what comes before it by a dot. */
function Fact({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center gap-x-2">
      <span aria-hidden="true">·</span>
      {children}
    </span>
  )
}

/**
 * The card's name as a button for the keyboard and screen readers, spread over
 * the card so its focus ring goes round it. A pointer passes through to the
 * card underneath, and a press of Enter reaches the card's click as well.
 */
function CardName({ name }: { name: string }) {
  return (
    <button
      type="button"
      data-focus="card"
      aria-label={name}
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
      className="pointer-events-none absolute inset-0 z-10 rounded-card"
    />
  )
}

/** A job the configuration holds but the engine does not run yet, which opens in the editor. */
function DraftCard({ name, hueIndex, onOpen }: { name: string; hueIndex: number; onOpen: () => void }) {
  const { t } = useT()
  return (
    <li className="relative cursor-pointer" onClick={onOpen}>
      <CardName name={name} />
      <Card title={name} hueIndex={hueIndex}>
        <span className="flex items-center gap-3">
          <span className="glim-row-glyph flex h-10 w-10 shrink-0 items-center justify-center rounded-control [&_svg]:h-5 [&_svg]:w-5">
            <DirectionGlyph direction="both" />
          </span>
          <Badge tone="neutral">{t('edit.unsaved')}</Badge>
        </span>
      </Card>
    </li>
  )
}

/** The order and the filter somebody set for the list, kept in this browser as the folded groups are. */
function useListLook(): [ListLook, (next: ListLook) => void] {
  const KEY = 'arrowloop.jobList'
  const [look, setLook] = useState<ListLook>(() => {
    try {
      return readLook(localStorage.getItem(KEY))
    } catch {
      return PLAIN_LOOK
    }
  })
  function change(next: ListLook) {
    setLook(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      // A browser that keeps nothing still sorts and filters for this visit.
    }
  }
  return [look, change]
}
