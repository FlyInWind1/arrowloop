import { Fragment, useCallback, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { jobCopy, nameTaken, stateFor, uniqueName } from '../lib/jobCopy.data'
import { mergeJobs } from '../lib/jobMerge'
import { byJobOrder } from '../lib/jobOrder'

import { HueChoice } from '@glimstone/react/HueChoice'
import { NumberField as CountField } from '@glimstone/react/NumberField'
import { Popover } from '@glimstone/react/Popover'
import { Selector } from '@glimstone/react/Selector'

import { Choice, Field, FieldRow, Lines, NumberField } from '../components/Field'
import { api, type Direction, type Mode, type RawJob, type Remote } from '../lib/api'
import { IconAdd, IconFilter, IconSchedules, IconSync, IconTransfer, IconTrash } from '../components/glyphs'
import { JobBrakes } from '../components/JobBrakes'
import { JobNetwork } from '../components/JobNetwork'
import { JobParts, PartGroup } from '../components/JobParts'
import { JobWay } from '../components/JobWay'
import { MinAge } from '../components/MinAge'
import { ModePicker } from '../components/ModePicker'
import { DurationField, QuietPeriod } from '../components/QuietPeriod'
import { PatternExamples } from '../components/PatternExamples'
import { SharedListField } from '../components/SharedLists'
import { placeOffers, type Known } from '../components/FolderPicker'
import { ScheduleDetails, ScheduleKinds, useSchedule } from '../components/Schedule'
import { Toggle } from '../lib/glimstone/Toggle'
import { describeCadence, readCadence } from '../lib/cadence'
import { capitalized } from '../lib/capitalized'
import { RECONNECT_FOR, reconnectForWritten } from '../lib/reconnect.data'
import { AT_START, atStartOf, runAtStartFor, type AtStartChoice } from '../lib/atStart'
import { errorText } from '../lib/errorText'
import { useHost, type SharedLists } from '../lib/host'
import { takesNothing } from '../lib/sharedLists'
import { networkWritten, sharedLimits } from '../lib/jobNetwork'
import { overNetwork } from '../lib/localTarget'
import { MOST_VERSIONS } from '../lib/versions.data'
import { MOD_WINDOW, ownTolerance, TOLERANCE_UNITS } from '../lib/duration'
import { useT } from '../lib/i18n'
import { hueOf, ownColor, type JobGroup } from '../lib/jobGroups'
import { wholeNumber } from './settings/rows'
import { JobGroupWindow, newGroupId, useHueText } from '../components/JobGroupWindow'

/**
 * What a new job starts out ignoring: files the operating system or a tool
 * rewrites on its own, which would only produce noise and conflicts.
 */
export const DEFAULT_EXCLUDES = [
  // Half-written by definition.
  '*.tmp',
  '*.temp',
  '*.part',
  '*.crdownload',
  '~$*',
  // Written by file managers merely looking at a folder.
  'Thumbs.db',
  'desktop.ini',
  '.DS_Store',
  '._*',
  // Whole trees the system owns and rewrites without being asked.
  '**/$RECYCLE.BIN/**',
  '**/System Volume Information/**',
  '**/.Trash-*/**',
  '**/@eaDir/**',
  '**/lost+found/**',
  // Caches that regenerate. Copying them is slower than rebuilding them.
  '**/node_modules/**',
  '**/.git/**',
]

/**
 * The job list shared by the list and the form on the Jobs tab, and every edit
 * to it. It writes the configuration file through the same validator a
 * hand-edited file meets.
 */
export function useJobConfig(onSaved: () => void) {
  const { t } = useT()
  const [jobs, setJobs] = useState<RawJob[] | null>(null)
  const [groups, setGroups] = useState<JobGroup[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [known, setKnown] = useState<Known[]>([])
  const [remotes, setRemotes] = useState<Remote[]>([])
  const [newJob, setNewJob] = useState<Partial<RawJob>>({})
  const [phone, setPhone] = useState(false)
  // The file as this page last read or wrote it, which tells the edits made
  // here from changes made elsewhere since.
  const base = useRef<RawJob[]>([])

  useEffect(() => {
    api
      .config()
      .then((c) => {
        base.current = c.jobs
        setJobs(c.jobs)
        setGroups(c.groups ?? [])
      })
      .catch((e: Error) => setError(e.message))
    // The engine's own values for every setting a job carries, which a new
    // job starts from. Without them it starts empty and the engine fills in
    // the same values when it loads the job.
    api
      .settings()
      .then((got) => setNewJob(got.newJob ?? {}))
      .catch(() => setNewJob({}))
    api
      .capabilities()
      .then((c) => setPhone(!!c.device))
      .catch(() => setPhone(false))
  }, [])

  // Registered drives and configured targets, offered so nobody has to retype
  // their exact spelling. Both open in the picker rather than being taken
  // whole, so a folder on them can be chosen; a drive that is not plugged in
  // cannot be opened and is taken whole.
  useEffect(() => {
    void Promise.allSettled([api.volumes(), api.remotes()]).then(([v, r]) => {
      const drives = v.status === 'fulfilled' ? v.value.volumes : []
      const targets = r.status === 'fulfilled' ? r.value.remotes : []
      setRemotes(targets)
      setKnown(placeOffers(drives, targets))
    })
  }, [])

  const patch = useCallback((at: number, next: Partial<RawJob>) => {
    setSaved(false)
    setJobs((prev) => prev && prev.map((j, i) => (i === at ? { ...j, ...next } : j)))
  }, [])

  /** Puts an entry back as it was, for an edit that was cancelled. */
  const replace = useCallback((at: number, job: RawJob) => {
    setJobs((prev) => prev && prev.map((j, i) => (i === at ? job : j)))
  }, [])

  /**
   * Writes the edits on this tab into the file as it stands now, read again
   * first, so a job added or changed elsewhere since the page loaded stays,
   * and takes back what the server made of it.
   */
  const save = useCallback(async () => {
    if (!jobs) return false
    setBusy(true)
    setError(null)
    try {
      const { jobs: file } = await api.config()
      const mine = jobs.map((j) => (base.current.includes(j) ? j : networkWritten(j)))
      const result = await api.saveConfig(mergeJobs(base.current, mine, file))
      base.current = result.jobs
      setJobs(result.jobs)
      setSaved(true)
      onSaved()
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }, [jobs, onSaved])

  /**
   * Changes one saved job in the file as it stands now, read again first, so
   * neither the unsaved edits on other cards nor a change made in another
   * window since this page loaded go with it.
   */
  const writeOne = useCallback(
    async (change: (file: RawJob[]) => RawJob[]) => {
      setBusy(true)
      setError(null)
      try {
        const { jobs: file } = await api.config()
        await api.saveConfig(change(file))
        base.current = change(base.current)
        setSaved(true)
        onSaved()
        return true
      } catch (e) {
        setError((e as Error).message)
        return false
      } finally {
        setBusy(false)
      }
    },
    [onSaved],
  )

  /**
   * Adds a draft job and returns its index, so the caller can open it, or null
   * while the job list has not loaded: a save would write the draft alone over
   * every job in the file.
   *
   * The index comes from the current jobs rather than from inside a state
   * updater, which React runs later. A new job is enabled: with neither side
   * set the validator treats it as a draft. It starts with every value the
   * engine gives a new job, so it carries all of them from its first save.
   */
  const add = useCallback((): number | null => {
    if (!jobs) return null
    setSaved(false)
    // Two jobs with one name would be one job to every list, log and record.
    const name = uniqueName(t('edit.newJob'), jobs.map((j) => j.name ?? ''))
    const next: RawJob = {
      ...newJob,
      ...(phone && sharedLimits(jobs)),
      name,
      left: '',
      right: '',
      state: stateFor(name, jobs),
      exclude: newJob.exclude ?? [...DEFAULT_EXCLUDES],
    }
    setJobs([...jobs, next])
    return jobs.length
  }, [jobs, newJob, phone, t])

  /**
   * Removes the entry at `at` from this tab's list. A saved job, named by
   * `saved`, also leaves the file straight away, since the removal was already
   * confirmed; a draft only ever lived here.
   *
   * `alsoState` deletes the job's state database first, while the job is still
   * in the configuration: the server resolves the path from the job's entry, so
   * nothing here can name a file outside it. A job that runs right now stays
   * until its run is over. Any other failure there is shown but does not stop
   * the removal, since the database is only a cache.
   *
   * `gone` runs in the same render as the shorter list, for state that points
   * into it by position.
   */
  const remove = useCallback(
    async (at: number, alsoState: boolean, saved?: string, gone?: () => void) => {
      setSaved(false)
      if (saved !== undefined) {
        if (alsoState) {
          try {
            await api.forgetJobState(saved)
          } catch (e) {
            setError(errorText(t, e))
            if ((e as { code?: string }).code === 'job-running') return
          }
        }
        if (!(await writeOne((file) => file.filter((j) => j.name !== saved)))) return
      }
      setJobs((prev) => prev && prev.filter((_, i) => i !== at))
      gone?.()
    },
    [writeOne],
  )

  /**
   * Holds or releases a saved job's schedule and writes it straight away,
   * unlike `patch`, because it is pressed on a card with no form open and no
   * save button. A held job can still be started by hand.
   */
  const setDisabled = useCallback(
    async (name: string, disabled: boolean) => {
      setSaved(false)
      const hold = (list: RawJob[]) => list.map((j) => (j.name === name ? { ...j, disabled } : j))
      if (await writeOne(hold)) setJobs((prev) => prev && hold(prev))
    },
    [writeOne],
  )

  /**
   * Writes the order somebody gave the jobs. This tab's list follows it, or
   * its next save would put the jobs back where they were.
   */
  const reorder = useCallback(
    async (names: string[]) => {
      setError(null)
      try {
        await api.orderJobs(names)
        const rank = byJobOrder(names)
        setJobs((prev) => prev && [...prev].sort((a, b) => rank(a.name ?? '', b.name ?? '')))
        onSaved()
        return true
      } catch (e) {
        setError((e as Error).message)
        return false
      }
    },
    [onSaved],
  )

  /**
   * Writes the groups and where each job stands, as a drop or a change to a
   * group leaves them, and takes back the order and the groups from the file.
   */
  const regroup = useCallback(
    async (next: JobGroup[], placed: { job: string; group: string }[]) => {
      setError(null)
      try {
        const saved = await api.saveGroups(next, placed)
        setGroups(saved.groups ?? [])
        const { jobs: file } = await api.config()
        base.current = file
        setJobs(file)
        onSaved()
        return true
      } catch (e) {
        setError((e as Error).message)
        return false
      }
    },
    [onSaved],
  )

  /**
   * Adds a group, made in a job's window, and leaves the jobs alone: the job
   * joins it with the window's own save, and the other jobs keep their edits.
   */
  const addGroup = useCallback(
    async (group: JobGroup) => {
      setError(null)
      try {
        const saved = await api.saveGroups([...groups, group], [])
        setGroups(saved.groups ?? [])
        return true
      } catch (e) {
        setError((e as Error).message)
        return false
      }
    },
    [groups],
  )

  /**
   * Copies a job as a draft in the form, not yet written, and returns its
   * index. The copy's name, own state database and held state come from
   * jobCopy, shared with the phone.
   */
  const duplicate = useCallback(
    (at: number): number => {
      setSaved(false)
      const current = jobs ?? []
      const source = current[at]
      if (!source) return at
      const copy = jobCopy<RawJob>(
        source,
        current,
        t('edit.copySuffix'),
        t('edit.newJob'),
      )
      // The server gives a job under a new name no commands, so the draft
      // should not show any either.
      delete copy.before
      delete copy.after
      setJobs([...current, copy])
      return current.length
    },
    [jobs, t],
  )

  return { jobs, groups, known, remotes, newJob, error, saved, busy, patch, replace, save, add, remove, setDisabled, duplicate, reorder, regroup, addGroup }
}

/**
 * A job's direction and mode as the file holds them. Every other mode and a
 * minimum age need a source side, and a two-way job says sync rather than
 * nothing, or it would take a default mirror.
 */
function wayPatch(direction: Direction, mode: Mode = 'sync'): Partial<RawJob> {
  return direction === 'both' ? { direction, mode: 'sync', minAgeDays: undefined } : { direction, mode }
}

/**
 * A job's two sides with the direction between them.
 */
export function JobSides({
  job,
  known,
  remotes,
  patch,
  problem,
}: {
  job: RawJob
  known: Known[]
  remotes: Remote[]
  patch: (next: Partial<RawJob>) => void
  problem?: ComponentProps<typeof JobWay>['problem']
}) {
  return (
    <JobWay
      left={job.left ?? ''}
      right={job.right ?? ''}
      direction={job.direction ?? 'both'}
      onLeft={(v) => patch({ left: v })}
      onRight={(v) => patch({ right: v })}
      onDirection={(v) => patch(wayPatch(v, job.mode))}
      known={known}
      remotes={remotes}
      problem={problem}
    />
  )
}

/**
 * One job's settings: its name, group and colour, its sides as a bridge, and
 * everything else in five parts whose tabs say how each one is set.
 */
export function JobForm({
  job,
  sides,
  others = [],
  groups = [],
  onAddGroup,
  remotes,
  newJob,
  patch,
}: {
  job: RawJob
  /** The job's JobSides, which stand between its name and its parts. */
  sides?: ReactNode
  /** The configuration's other jobs, any of which this one can start next. */
  others?: RawJob[]
  /** The groups the job can be listed in. */
  groups?: JobGroup[]
  /** Writes a group made here, which the job then joins. Without it no group can be made here. */
  onAddGroup?: (group: JobGroup) => Promise<boolean>
  remotes: Remote[]
  /** What a new job starts with. */
  newJob?: Partial<RawJob>
  patch: (next: Partial<RawJob>) => void
}) {
  const { t, lang } = useT()
  const host = useHost()
  const [lists, setLists] = useState<SharedLists | null>(null)
  useEffect(() => {
    host
      .sharedLists?.()
      .then(setLists)
      .catch(() => setLists(null))
  }, [host])
  const emptySets = lists
    ? Object.entries({ ...lists.sets, ...lists.files }).flatMap(([name, patterns]) => (patterns.length === 0 ? [name] : []))
    : []
  const direction: Direction = job.direction ?? 'both'
  const mode: Mode = job.mode ?? 'sync'
  const [making, setMaking] = useState<JobGroup | null>(null)
  // One set back to the engine's own stays in view until the window closes.
  const [hadTolerance] = useState(() => ownTolerance(job.modWindow))
  const tolerance = hadTolerance || ownTolerance(job.modWindow)
  const schedule = useSchedule({
    value: job.schedule ?? '',
    watch: !!job.watch,
    settle: job.watchSettle ?? '',
    realTime: true,
    onChange: patch,
  })
  const transfers = job.transfers ?? 4
  const rules = [job.include, job.exclude, job.includeSets, job.excludeSets].reduce((sum, list) => sum + (list?.length ?? 0), 0)

  const when = (
    <>
      <FieldRow label={t('edit.when')} data-new="schedule-hs">
        <ScheduleKinds editor={schedule} />
      </FieldRow>
      <ScheduleDetails editor={schedule} />
      {/* Zero is written as 0s, since an empty quiet period would take the
          engine's own five seconds. */}
      <FieldRow label={t('edit.quietPeriod')} hint={t('edit.quietHint')}>
        <QuietPeriod value={job.quietPeriod ?? ''} onChange={(v) => patch({ quietPeriod: v || '0s' })} />
      </FieldRow>
      <FieldRow label={t('edit.runAtStart')} data-new="at-start-due">
        <Selector<'one', AtStartChoice>
          value={atStartOf(job.runAtStart)}
          onChange={(v) => patch({ runAtStart: runAtStartFor(v) })}
          items={AT_START.map((c) => ({ id: c, label: t(`atStart.${c}`), hint: t(`atStart.${c}Hint`) }))}
        />
      </FieldRow>
      <FieldRow label={t('edit.then')} hint={t('edit.thenHint')} data-new="job-chain">
        <Choice
          value={job.then ?? ''}
          onChange={(v) => patch({ then: v || undefined })}
          label={t('edit.then')}
          options={[
            { value: '', label: t('edit.thenNone') },
            ...others.filter((o) => o.name).map((o) => ({ value: o.id ?? o.name!, label: o.name! })),
          ]}
        />
      </FieldRow>
      {/* Shown and never edited: the server keeps what the file says, since a
          command set here would run with the rights of the process. Another
          instance keeps its own. */}
      {!host.name && (job.before || job.after) && (
        <Field label={t('edit.commands')} hint={t('edit.commandsHint')} plain>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-body">
            {(
              [
                ['edit.before', job.before],
                ['edit.after', job.after],
              ] as const
            )
              .filter(([, command]) => command)
              .map(([key, command]) => (
                <Fragment key={key}>
                  <dt className="text-stone-textMuted">{t(key)}</dt>
                  <dd className="min-w-0 break-all font-mono">{command}</dd>
                </Fragment>
              ))}
          </dl>
        </Field>
      )}
    </>
  )

  const files = (
    <>
      <div className="flex flex-col gap-6">
        <PartGroup title={t('edit.inclusions')}>
          <Field label={t('engine.sets')} hint={t('edit.includeSetsHint')} plain>
            <SharedListField label={t('edit.inclusions')} job={job} way="include" lists={lists} onLists={setLists} onChange={patch} />
            {takesNothing(job, emptySets) && <p className="text-subline text-statusWarn">{t('edit.includesNothing')}</p>}
          </Field>
          <Field label={t('edit.ownInclude')} hint={t('edit.includeHint')} end={<PatternExamples />} plain>
            <Lines label={t('edit.ownInclude')} value={job.include ?? []} onChange={(v) => patch({ include: v })} placeholder={'*.tar.gz\nsrc/**'} />
          </Field>
        </PartGroup>
        <PartGroup title={t('edit.exclude')}>
          <Field label={t('engine.sets')} hint={t('edit.excludeSetsHint')} plain>
            <SharedListField label={t('edit.exclude')} job={job} way="exclude" lists={lists} onLists={setLists} onChange={patch} />
          </Field>
          <Field label={t('edit.ownExclude')} hint={t('edit.excludeHint')} end={<PatternExamples />} plain>
            <Lines label={t('edit.ownExclude')} value={job.exclude ?? []} onChange={(v) => patch({ exclude: v })} placeholder={'*.tmp\n**/node_modules/**'} />
          </Field>
        </PartGroup>
      </div>
      <FieldRow label={t('edit.emptyDirs')}>
        <Toggle checked={!!job.emptyDirs} onChange={(v) => patch({ emptyDirs: v })} label={t('edit.emptyDirs')} hideLabel />
      </FieldRow>
      <FieldRow label={t('edit.links')} hint={t('edit.linksHint')} data-new="keep-links">
        <Toggle checked={!!job.links} onChange={(v) => patch({ links: v })} label={t('edit.links')} hideLabel />
      </FieldRow>
      <FieldRow label={t('edit.metadata')} hint={t('edit.metadataHint')}>
        <Toggle checked={!!job.metadata} onChange={(v) => patch({ metadata: v })} label={t('edit.metadata')} hideLabel />
      </FieldRow>
    </>
  )

  const deleted = (
    <>
      {/* Inverted from the stored `noTrash`, since a switch labelled with a
          negative gets flipped the wrong way, and here that deletes files.
          Another instance keeps its trash as its owner set it. */}
      {!host.name && (
        <FieldRow label={t('edit.trash')} hint={t('edit.trashHint')}>
          <Toggle checked={!job.noTrash} onChange={(v) => patch({ noTrash: !v })} label={t('edit.trash')} hideLabel />
        </FieldRow>
      )}
      {/* A newer version can only win where both sides change. A file kept back
          on one side of a two-way job would look deleted there, so only a job
          with a source waits for a file to age. */}
      {direction === 'both' ? (
        <FieldRow label={t('edit.newerWins')} hint={t('edit.newerWinsHint')} data-new="newer-wins">
          <Toggle checked={!!job.newerWins} onChange={(v) => patch({ newerWins: v })} label={t('edit.newerWins')} hideLabel />
        </FieldRow>
      ) : (
        <FieldRow label={t('edit.minAge')} hint={t('edit.minAgeHint')} data-new="min-age">
          <MinAge value={job.minAgeDays} onChange={(days) => patch({ minAgeDays: days })} />
        </FieldRow>
      )}
      <FieldRow label={t('edit.versions')} hint={t('edit.versionsHint')} data-new="keep-versions">
        {/* As wide as the brakes' fields below, which stand in a group of their own. */}
        <CountField
          className="min-w-36 pointer-coarse:min-w-46"
          value={job.keepVersions ?? 0}
          min={0}
          max={MOST_VERSIONS}
          onChange={(e) => {
            const n = wholeNumber(e.currentTarget.value)
            if (n !== null) patch({ keepVersions: n || undefined })
          }}
        />
      </FieldRow>
      <JobBrakes job={job} defaults={newJob} patch={patch} />
    </>
  )

  const transfer = (
    <>
      <FieldRow label={t('engine.transfers')} short>
        <NumberField value={transfers} min={1} max={64} label={t('engine.transfers')} onChange={(v) => patch({ transfers: v })} />
      </FieldRow>
      <FieldRow label={t('engine.compareBy')} hint={t('engine.compareByHint')} data-new="compare-by">
        <Selector<'one', 'auto' | 'size' | 'content' | 'name'>
          value={job.compareBy ?? 'auto'}
          onChange={(next) => patch({ compareBy: next === 'auto' ? undefined : next })}
          items={[
            { id: 'auto', label: t('engine.compareAuto') },
            { id: 'size', label: t('engine.compareSize') },
            { id: 'content', label: t('engine.compareContent') },
            { id: 'name', label: t('engine.compareName') },
          ]}
        />
      </FieldRow>
      {tolerance && (
        <FieldRow label={t('engine.modWindow')} hint={t('engine.modWindowHint')}>
          <DurationField
            value={job.modWindow || MOD_WINDOW}
            onChange={(v) => patch({ modWindow: v || '0s' })}
            label={t('engine.modWindow')}
            unitLabel={`${t('engine.modWindow')}: ${t('edit.quietUnit')}`}
            units={TOLERANCE_UNITS}
          />
        </FieldRow>
      )}
      <FieldRow label={t('edit.reconnectFor')} hint={t('edit.reconnectForHint')} data-new="reconnect-for">
        <DurationField
          value={job.reconnectFor || RECONNECT_FOR}
          onChange={(v) => patch({ reconnectFor: reconnectForWritten(v) })}
          label={t('edit.reconnectFor')}
          unitLabel={`${t('edit.reconnectFor')}: ${t('edit.quietUnit')}`}
        />
      </FieldRow>
      <FieldRow label={t('edit.ignoreDenied')} hint={t('edit.ignoreDeniedHint')} data-new="ignore-denied">
        <Toggle checked={!!job.ignoreDenied} onChange={(v) => patch({ ignoreDenied: v })} label={t('edit.ignoreDenied')} hideLabel />
      </FieldRow>
      <FieldRow label={t('edit.checkAfterRun')} hint={t('edit.checkAfterRunHint')} data-new="check-after-run">
        <Toggle checked={!!job.checkAfterRun} onChange={(v) => patch({ checkAfterRun: v })} label={t('edit.checkAfterRun')} hideLabel />
      </FieldRow>
      {/* Another instance has networks and VPNs of its own, and keeps what its
          owner chose. */}
      {!host.name && (
        <JobNetwork
          job={job}
          across={overNetwork(job.left ?? '', remotes) || overNetwork(job.right ?? '', remotes)}
          patch={patch}
        />
      )}
    </>
  )

  return (
    <div className="flex flex-col gap-5 pb-2">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            aria-label={t('edit.name')}
            placeholder={t('edit.name')}
            value={job.name ?? ''}
            onChange={(e) => patch({ name: e.target.value })}
            className="al-job-name text-status font-semibold"
          />
          <div className="w-48">
            <Choice
              value={job.group ?? ''}
              onChange={(v) => (v === NEW_GROUP ? setMaking({ id: newGroupId(), name: '' }) : patch({ group: v || undefined }))}
              label={t('edit.group')}
              options={[
                { value: '', label: t('edit.groupNone') },
                ...groups.map((g) => ({ value: g.id, label: g.name })),
                ...(onAddGroup ? [{ value: NEW_GROUP, label: t('groups.add'), glyph: <IconAdd /> }] : []),
              ]}
            />
          </div>
          <JobColour value={job.color} onChange={(color) => patch({ color })} />
        </div>
        {nameTaken(job, others) && (
          <p role="alert" className="text-subline text-statusFail">
            {t('edit.nameTaken')}
          </p>
        )}
      </div>
      {sides}
      <JobParts
        label={t('nav.settings')}
        parts={[
          {
            id: 'happens',
            label: t('edit.part.happens'),
            value: direction === 'both' ? t('direction.both') : t(`mode.${mode}`),
            glyph: <IconSync />,
            panel: <ModePicker direction={direction} mode={mode} onChange={(way, next) => patch(wayPatch(way, next))} />,
          },
          {
            id: 'when',
            label: t('edit.part.when'),
            value: capitalized(describeCadence(readCadence(job.schedule ?? '', !!job.watch), t), lang),
            glyph: <IconSchedules />,
            panel: when,
          },
          {
            id: 'files',
            label: t('edit.part.files'),
            value: rules ? t('edit.part.rules', { count: rules }) : t('edit.part.allFiles'),
            glyph: <IconFilter />,
            panel: files,
          },
          {
            id: 'deleted',
            label: t('edit.part.deleted'),
            value: host.name ? undefined : t(job.noTrash ? 'edit.part.forGood' : 'edit.part.toTrash'),
            glyph: <IconTrash />,
            panel: deleted,
          },
          {
            id: 'transfer',
            label: t('edit.part.transfer'),
            value: t('edit.part.atOnce', { count: transfers }),
            glyph: <IconTransfer />,
            panel: transfer,
          },
        ]}
      />
      {making && onAddGroup && (
        <JobGroupWindow
          group={making}
          taken={groups.map((g) => g.name)}
          onSave={(group) =>
            void onAddGroup(group).then((ok) => {
              if (!ok) return
              patch({ group: group.id })
              setMaking(null)
            })
          }
          onClose={() => setMaking(null)}
        />
      )}
    </div>
  )
}

/** The group field's entry that makes a new group, which no id the engine gives can be. */
const NEW_GROUP = '+'

/** The job's colour as a dot that opens the palette. */
function JobColour({ value, onChange }: { value?: string; onChange: (color?: string) => void }) {
  const { t } = useT()
  const hues = useHueText()
  const dot = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        ref={dot}
        type="button"
        aria-label={t('edit.color')}
        data-tip={t('edit.color')}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="al-job-colour"
      >
        <span data-none={!value || undefined} style={{ background: value && (ownColor(value) ?? `var(--rb-${hueOf(value)})`) }} />
      </button>
      <Popover open={open} anchor={dot.current} label={t('edit.color')} onClose={() => setOpen(false)}>
        <div className="al-job-palette">
          <HueChoice value={value} onChange={onChange} label={t('edit.color')} text={hues} />
        </div>
      </Popover>
    </>
  )
}
