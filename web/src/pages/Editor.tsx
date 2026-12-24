import { Children, Fragment, isValidElement, useCallback, useEffect, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react'
import { jobCopy, uniqueName } from '../lib/jobCopy.data'
import { mergeJobs } from '../lib/jobMerge'
import { byJobOrder } from '../lib/jobOrder'

import { Collapsible } from '@glimstone/react/Collapsible'

import { Choice, Field, FieldRow, Lines, NumberField, Text } from '../components/Field'
import { api, type Direction, type Mode, type RawJob, type Remote } from '../lib/api'
import { SettingRow } from '../components/SettingRow'
import { JobWay } from '../components/JobWay'
import { MinAge } from '../components/MinAge'
import { DurationField, QuietPeriod } from '../components/QuietPeriod'
import { SharedListField } from '../components/SharedLists'
import { placeOffers, type Known } from '../components/FolderPicker'
import { ScheduleDetails, ScheduleKinds, useSchedule } from '../components/Schedule'
import { HUE_OFFSET, Selector } from '../components/Selector'
import { SubCard } from '../lib/glimstone/SubCard'
import { Toggle } from '../lib/glimstone/Toggle'
import { MODES } from '../lib/modes'
import { MAX_RECONNECT_TRIES, MIN_RECONNECT_TRIES, RECONNECT_PAUSE, RECONNECT_TRIES, reconnectTries } from '../lib/reconnect.data'
import { AT_START, atStartOf, runAtStartFor, type AtStartChoice } from '../lib/atStart'
import { errorText } from '../lib/errorText'
import { useHost, type SharedLists } from '../lib/host'
import { takesNothing } from '../lib/sharedLists'
import { overNetwork } from '../lib/localTarget'
import { tunnelName, vpnChoiceNote, type VpnState } from '../lib/vpn'
import { MOD_WINDOW, TOLERANCE_UNITS } from '../lib/duration'
import { useT } from '../lib/i18n'
import type { JobGroup } from '../lib/jobGroups'
import { HueChoice } from '@glimstone/react/HueChoice'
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
      setKnown(placeOffers(drives, targets, t))
    })
  }, [t])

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
      const result = await api.saveConfig(mergeJobs(base.current, jobs, file))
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
      name,
      left: '',
      right: '',
      state: `state/${name}.db`,
      exclude: newJob.exclude ?? [...DEFAULT_EXCLUDES],
    }
    setJobs([...jobs, next])
    return jobs.length
  }, [jobs, newJob, t])

  /**
   * Removes the entry at `at` from this tab's list. A saved job, named by
   * `saved`, also leaves the file straight away, since the removal was already
   * confirmed; a draft only ever lived here.
   *
   * `alsoState` deletes the job's state database first, while the job is still
   * in the configuration: the server resolves the path from the job's entry, so
   * nothing here can name a file outside it. A failure there is shown but does
   * not stop the removal, since the database is only a cache.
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
   * Changes fields of a saved job that are set outside its form, such as its
   * brakes, and writes them straight away the way setDisabled does, so a later
   * save of the form keeps them.
   */
  const amend = useCallback(
    async (name: string, change: (job: RawJob) => RawJob) => {
      setSaved(false)
      const apply = (list: RawJob[]) => list.map((j) => (j.name === name ? change(j) : j))
      if (await writeOne(apply)) setJobs((prev) => prev && apply(prev))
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
        current.map((j) => j.name ?? ''),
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

  return { jobs, groups, known, remotes, newJob, error, saved, busy, patch, replace, save, add, remove, setDisabled, amend, duplicate, reorder, regroup, addGroup }
}

/** The state file's box, wide enough to read a path beside its name. */
const PATH_W = 'w-[31rem]'

/**
 * A job's two sides with the direction between them, which its window shows
 * above the card holding the rest.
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
      // Every other mode and a minimum age need a source side. A two-way job
      // says sync rather than nothing, or it would take a default mirror.
      onDirection={(v) =>
        patch(v === 'both' ? { direction: v, mode: 'sync', minAgeDays: undefined } : { direction: v, mode: job.mode ?? 'sync' })
      }
      known={known}
      remotes={remotes}
      problem={problem}
    />
  )
}

/**
 * One job's settings besides its sides: its name, where it stands in the list
 * and when it runs, which with the sides is all a new job needs, then every
 * other setting in parts of its own: what it syncs, how it syncs and the
 * connection it takes. Those parts open in place, the one exception to
 * GlimStone's rule 26 the job window makes, so a new job stays short. They are
 * shut for a new job and open for one that is edited.
 */
export function JobForm({
  job,
  others = [],
  groups = [],
  onAddGroup,
  remotes,
  added,
  patch,
}: {
  job: RawJob
  /** The configuration's other jobs, any of which this one can start next. */
  others?: RawJob[]
  /** The groups the job can be listed in. */
  groups?: JobGroup[]
  /** Writes a group made here, which the job then joins. Without it no group can be made here. */
  onAddGroup?: (group: JobGroup) => Promise<boolean>
  remotes: Remote[]
  /** A job made for this window, which opens with its parts shut. */
  added: boolean
  patch: (next: Partial<RawJob>) => void
}) {
  const { t } = useT()
  const hues = useHueText()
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
  const [making, setMaking] = useState<JobGroup | null>(null)
  const schedule = useSchedule({
    value: job.schedule ?? '',
    watch: !!job.watch,
    settle: job.watchSettle ?? '',
    realTime: true,
    onChange: patch,
  })

  return (
    <div className="flex flex-col gap-6 pb-2">
      <div className="flex flex-col gap-4">
        {/* On a phone the field drops under its name and takes the line. */}
        <FieldRow label={t('edit.name')} width="w-72 max-sm:grow">
          <Text value={job.name ?? ''} onChange={(v) => patch({ name: v })} label={t('edit.name')} />
        </FieldRow>
        <SettingRow label={t('edit.group')}>
          <span className="grid w-72 max-w-full">
            <Choice
              value={job.group ?? ''}
              onChange={(v) => (v === NEW_GROUP ? setMaking({ id: newGroupId(), name: '' }) : patch({ group: v || undefined }))}
              label={t('edit.group')}
              options={[
                { value: '', label: t('edit.groupNone') },
                ...groups.map((g) => ({ value: g.id, label: g.name })),
                ...(onAddGroup ? [{ value: NEW_GROUP, label: t('groups.add') }] : []),
              ]}
            />
          </span>
        </SettingRow>
        <SettingRow label={t('edit.color')}>
          <HueChoice value={job.color} onChange={(color) => patch({ color })} label={t('edit.color')} text={hues} />
        </SettingRow>
        <SettingRow label={t('edit.when')}>
          <span data-new="schedule-hs" className="flex max-w-full">
            <ScheduleKinds editor={schedule} />
          </span>
        </SettingRow>
        <ScheduleDetails editor={schedule} />
      </div>

      <div data-new="job-advanced" className="flex flex-col gap-2">
        <Fold label={t('edit.whatToSync')} shut={added} boxes>
          <SubCard title={t('edit.inclusions')}>
            <Field label={t('engine.sets')} hint={t('edit.includeSetsHint')} plain>
              <SharedListField label={t('edit.inclusions')} job={job} way="include" lists={lists} onLists={setLists} onChange={patch} />
              {takesNothing(job, emptySets) && <p className="text-subline text-statusWarn">{t('edit.includesNothing')}</p>}
            </Field>
            <Field label={t('edit.ownInclude')} hint={t('edit.includeHint')}>
              <Lines value={job.include ?? []} onChange={(v) => patch({ include: v })} placeholder={'*.tar.gz\nsrc/**'} />
            </Field>
          </SubCard>
          <SubCard title={t('edit.exclude')}>
            <Field label={t('engine.sets')} hint={t('edit.excludeSetsHint')} plain>
              <SharedListField label={t('edit.exclude')} job={job} way="exclude" lists={lists} onLists={setLists} onChange={patch} />
            </Field>
            <Field label={t('edit.ownExclude')} hint={t('edit.excludeHint')}>
              <Lines value={job.exclude ?? []} onChange={(v) => patch({ exclude: v })} placeholder={'*.tmp\n**/node_modules/**'} />
            </Field>
          </SubCard>
        </Fold>

        <Fold label={t('edit.foldFiles')} shut={added}>
          <SettingRow label={t('edit.emptyDirs')}>
            <Toggle checked={!!job.emptyDirs} onChange={(v) => patch({ emptyDirs: v })} label={t('edit.emptyDirs')} hideLabel />
          </SettingRow>
          <div data-new="keep-links">
            <SettingRow label={t('edit.links')} hint={t('edit.linksHint')}>
              <Toggle checked={!!job.links} onChange={(v) => patch({ links: v })} label={t('edit.links')} hideLabel />
            </SettingRow>
          </div>
          <SettingRow label={t('edit.metadata')} hint={t('edit.metadataHint')}>
            <Toggle checked={!!job.metadata} onChange={(v) => patch({ metadata: v })} label={t('edit.metadata')} hideLabel />
          </SettingRow>
          <div data-new="ignore-denied">
            <SettingRow label={t('edit.ignoreDenied')} hint={t('edit.ignoreDeniedHint')}>
              <Toggle checked={!!job.ignoreDenied} onChange={(v) => patch({ ignoreDenied: v })} label={t('edit.ignoreDenied')} hideLabel />
            </SettingRow>
          </div>
          {/* Three answers rather than a switch, since asking the two sides
              differs from never folding. */}
          <SettingRow label={t('engine.foldCase')} hint={t('engine.foldCaseHint')}>
            <Selector<'auto' | 'on' | 'off'>
              scale="small"
              low
              hug
              label={t('engine.foldCase')}
              value={job.foldCase === undefined ? 'auto' : job.foldCase ? 'on' : 'off'}
              onChange={(next) => patch({ foldCase: next === 'auto' ? undefined : next === 'on' })}
              options={[
                { value: 'auto', label: t('engine.foldAuto') },
                { value: 'on', label: t('engine.foldOn') },
                { value: 'off', label: t('engine.foldOff') },
              ]}
            />
          </SettingRow>
          <div data-new="compare-by">
            <SettingRow label={t('engine.compareBy')} hint={t('engine.compareByHint')}>
              <Selector<'auto' | 'size' | 'content' | 'name'>
                scale="small"
                low
                hug
                label={t('engine.compareBy')}
                value={job.compareBy ?? 'auto'}
                onChange={(next) => patch({ compareBy: next === 'auto' ? undefined : next })}
                options={[
                  { value: 'auto', label: t('engine.compareAuto') },
                  { value: 'size', label: t('engine.compareSize') },
                  { value: 'content', label: t('engine.compareContent') },
                  { value: 'name', label: t('engine.compareName') },
                ]}
              />
            </SettingRow>
          </div>
          <SettingRow label={t('engine.modWindow')} hint={t('engine.modWindowHint')}>
            <DurationField
              value={job.modWindow || MOD_WINDOW}
              onChange={(v) => patch({ modWindow: v || '0s' })}
              label={t('engine.modWindow')}
              unitLabel={`${t('engine.modWindow')}: ${t('edit.quietUnit')}`}
              units={TOLERANCE_UNITS}
            />
          </SettingRow>
        </Fold>

        <Fold label={t('edit.foldConflicts')} shut={added}>
          {/* The mode exists only once one side is the source, and a newer
              version can only win where both sides change. */}
          {direction !== 'both' && (
            <div data-new="copy-once">
              <SettingRow label={t('mode.label')}>
                <span data-new="mode-hs" className="flex max-w-full">
                  <Selector<Mode>
                    scale="small"
                    low
                    hug
                    label={t('mode.label')}
                    hueOffset={HUE_OFFSET.mode}
                    value={job.mode ?? 'sync'}
                    onChange={(v) => patch({ mode: v })}
                    options={MODES.map((m) => ({ value: m, label: t(`mode.${m}`), hint: t(`mode.${m}Hint`) }))}
                  />
                </span>
              </SettingRow>
            </div>
          )}
          {/* A file kept back on one side of a two-way job would look
              deleted there, so only a job with a source waits for a file
              to age. */}
          {direction !== 'both' && (
            <div data-new="min-age">
              <SettingRow label={t('edit.minAge')} hint={t('edit.minAgeHint')}>
                <MinAge value={job.minAgeDays} onChange={(days) => patch({ minAgeDays: days })} />
              </SettingRow>
            </div>
          )}
          {direction === 'both' && (
            <div data-new="newer-wins">
              <SettingRow label={t('edit.newerWins')} hint={t('edit.newerWinsHint')}>
                <Toggle checked={!!job.newerWins} onChange={(v) => patch({ newerWins: v })} label={t('edit.newerWins')} hideLabel />
              </SettingRow>
            </div>
          )}
          {/* Inverted from the stored `noTrash`, since a switch labelled
              with a negative gets flipped the wrong way, and here that
              deletes files. Another instance keeps its trash as its owner
              set it. */}
          {!host.name && (
            <SettingRow label={t('edit.trash')} hint={t('edit.trashHint')}>
              <Toggle checked={!job.noTrash} onChange={(v) => patch({ noTrash: !v })} label={t('edit.trash')} hideLabel />
            </SettingRow>
          )}
        </Fold>

        <Fold label={t('edit.foldTiming')} shut={added}>
          {/* Zero is written as 0s, since an empty quiet period would take
              the engine's own five seconds. */}
          <SettingRow label={t('edit.quietPeriod')} hint={t('edit.quietHint')}>
            <QuietPeriod value={job.quietPeriod ?? ''} onChange={(v) => patch({ quietPeriod: v || '0s' })} />
          </SettingRow>
          <SettingRow label={t('edit.runAtStart')}>
            <span data-new="at-start-due" className="flex max-w-full">
              <Selector<AtStartChoice>
                scale="small"
                low
                hug
                label={t('edit.runAtStart')}
                hueOffset={HUE_OFFSET.atStart}
                value={atStartOf(job.runAtStart)}
                onChange={(v) => patch({ runAtStart: runAtStartFor(v) })}
                options={AT_START.map((c) => ({ value: c, label: t(`atStart.${c}`), hint: t(`atStart.${c}Hint`) }))}
              />
            </span>
          </SettingRow>
          <div data-new="job-chain">
            <SettingRow label={t('edit.then')} hint={t('edit.thenHint')}>
              <span className="grid w-72 max-w-full">
                <Choice
                  value={job.then ?? ''}
                  onChange={(v) => patch({ then: v || undefined })}
                  label={t('edit.then')}
                  options={[
                    { value: '', label: t('edit.thenNone') },
                    ...others.filter((o) => o.name).map((o) => ({ value: o.id ?? o.name!, label: o.name! })),
                  ]}
                />
              </span>
            </SettingRow>
          </div>
          {/* Shown and never edited: the server keeps what the file says,
              since a command set here would run with the rights of the
              process. Another instance keeps its own. */}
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
        </Fold>

        <Fold label={t('settings.transfer')} shut={added}>
          <SettingRow label={t('engine.transfers')}>
            <NumberField value={job.transfers ?? 4} min={1} max={64} label={t('engine.transfers')} onChange={(v) => patch({ transfers: v })} />
          </SettingRow>
          <div data-new="reconnect-tries">
            <SettingRow label={t('edit.reconnectTries')} hint={t('edit.reconnectTriesHint')}>
              <NumberField
                value={job.reconnectTries ?? RECONNECT_TRIES}
                min={MIN_RECONNECT_TRIES}
                max={MAX_RECONNECT_TRIES}
                label={t('edit.reconnectTries')}
                onChange={(v) => patch({ reconnectTries: reconnectTries(v) })}
              />
            </SettingRow>
          </div>
          {/* Cleared, the pause leaves the file and the engine's own minute applies. */}
          <SettingRow label={t('edit.reconnectPause')} hint={t('edit.reconnectPauseHint')}>
            <DurationField
              value={job.reconnectPause ?? RECONNECT_PAUSE}
              onChange={(v) => patch({ reconnectPause: v || undefined })}
              label={t('edit.reconnectPause')}
              unitLabel={`${t('edit.reconnectPause')}: ${t('edit.quietUnit')}`}
            />
          </SettingRow>
          <div data-new="check-after-run">
            <SettingRow label={t('edit.checkAfterRun')} hint={t('edit.checkAfterRunHint')}>
              <Toggle checked={!!job.checkAfterRun} onChange={(v) => patch({ checkAfterRun: v })} label={t('edit.checkAfterRun')} hideLabel />
            </SettingRow>
          </div>
        </Fold>

        {/* The state database stays as the other instance has it. */}
        {!host.name && (
          <Fold label={t('edit.foldState')} shut={added}>
            <FieldRow label={t('edit.state')} hint={t('edit.stateHint')} width={PATH_W}>
              <Text value={job.state ?? ''} onChange={(v) => patch({ state: v })} label={t('edit.state')} mono />
            </FieldRow>
          </Fold>
        )}

        {/* Another instance has VPNs of its own or none, and keeps the
            choice as its owner made it. */}
        {!host.name && (
          <VpnChoice
            value={typeof job.vpn === 'string' ? job.vpn : ''}
            network={overNetwork(job.left ?? '', remotes) || overNetwork(job.right ?? '', remotes)}
            onChange={(vpn) => patch({ vpn: vpn || undefined })}
            shut={added}
          />
        )}
      </div>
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

/**
 * One part of the job window that opens in place, shut for a new job. Open,
 * its rows lie on a well of their own, so it is clear where the part ends and
 * the next one starts; a part made of boxes already has that. Its rows arrive
 * one after another each time it opens, on GlimStone's list stagger: the fold
 * shows them again after hiding them, which starts their entrance anew.
 */
function Fold({ label, shut, boxes = false, children }: { label: string; shut: boolean; boxes?: boolean; children: ReactNode }) {
  const rows = (
    <div className="flex flex-col gap-4">
      {Children.toArray(children).map((child, i) => (
        <div key={isValidElement(child) ? child.key : i} className="glim-stagger-row" style={{ '--row-i': i } as CSSProperties}>
          {child}
        </div>
      ))}
    </div>
  )
  return (
    <Collapsible label={label} defaultOpen={!shut}>
      <div className="pt-2">{boxes ? rows : <SubCard>{rows}</SubCard>}</div>
    </Collapsible>
  )
}

/**
 * The VPN of the settings the job's runs go through, or none, on an engine
 * that has VPNs and for a job with a side across the network, since folders
 * on this device never touch one. A job that names a VPN where it does
 * nothing, or one that is gone, as a job brought over from another machine,
 * keeps the choice, so it can be set to none.
 */
export function VpnChoice({
  value,
  network,
  onChange,
  shut = false,
}: {
  value: string
  network: boolean
  onChange: (next: string) => void
  /** Starts folded, as the other parts of a new job's window do. */
  shut?: boolean
}) {
  const { t } = useT()
  const [vpn, setVpn] = useState<{ offered: boolean; state?: VpnState } | null>(null)
  useEffect(() => {
    api
      .capabilities()
      .then(async (c) => setVpn(c.vpn ? { offered: true, state: await api.vpn() } : { offered: false }))
      .catch(() => setVpn(null))
  }, [])
  if (!vpn || (!value && (!vpn.offered || !network))) return null
  const tunnels = vpn.state?.tunnels ?? []
  const options = [
    { value: '', label: t('edit.vpnOff') },
    ...tunnels.map((x) => ({ value: x.id, label: tunnelName(x, vpn.state!.providers) })),
  ]
  const note = vpnChoiceNote(vpn.offered, tunnels, value)
  return (
    <Fold label={t('edit.connection')} shut={shut}>
      <div data-new="vpn">
        <SettingRow label={t('edit.vpn')} hint={t('edit.vpnHint')}>
          {/* The width of the editor's text fields, so a name and its place show in full. */}
          <span className="grid w-72 max-w-full">
            <Choice value={value} onChange={onChange} options={options} label={t('edit.vpn')} />
          </span>
        </SettingRow>
      </div>
      {note && (
        <p role="status" className={`text-subline ${note.fails ? 'text-statusWarn' : 'text-stone-textSub'}`}>
          {t(note.said)}
        </p>
      )}
    </Fold>
  )
}
