import { watchButtonRowFit } from '@glimstone/core'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

import { FailureText } from '../components/FailureText'
import { useClearance } from '../components/PageActions'
import { JobProgress } from '../components/JobProgress'
import { LongList } from '../components/LongList'
import { Empty, Num } from '../components/Shell'
import { SelectionMark } from '../components/SelectionMark'
import { IconNotSynced, IconPlay, IconToLeft, IconToRight, IconWarning } from '../components/glyphs'
import { Card } from '../lib/glimstone/Card'
import { Badge } from '../lib/glimstone/Badge'
import { Button } from '../lib/glimstone/Button'
import { IconAction } from '../components/IconAction'
import { IconTipButton } from '../lib/glimstone/IconTipButton'
import { InfoBubble } from '../lib/glimstone/InfoBubble'
import { SubCard } from '../lib/glimstone/SubCard'
import { actionName } from '../lib/actionName'
import { actionLanes, dueKey, dueSide, markKey, takesAway, type Lanes, type Mark } from '../lib/actionLanes'
import { leftOut, passedBy, toConfirm } from '../lib/confirmDeletes'
import { bytes } from '../lib/bytes'
import { otherVersionText } from '../lib/conflicts'
import { dayTime } from '../lib/dayTime'
import { allTo, canFlip, flippedLanes } from '../lib/flip'
import {
  ApiError,
  api,
  type Action,
  type Plan,
  type Resolution,
  type RunEvent,
  type Shown,
  type SideVersion,
  type Skip,
} from '../lib/api'
import { placesOf } from '../lib/entryLabel'
import type { Failure } from '../lib/failure'
import { useReason, useT, type TranslationKey } from '../lib/i18n'
import { usePlaces } from '../lib/places'
import { fileOn } from '../lib/planSides'

/** What the engine said, with the kind of failure where it named one. */
function failed(e: Error): { raw: string; failure?: Failure } {
  return { raw: e.message, failure: e instanceof ApiError ? e.failure : undefined }
}

/** A job's plan as a page of its own, for a shell that opens it there. */
export function Preview({ job, onDone }: { job: string; onDone: () => void }) {
  const { t } = useT()
  return (
    <Card title={t('preview.for', { job })} hueIndex={0}>
      <PreviewPlan job={job} onDone={onDone} />
    </Card>
  )
}

/**
 * A job's plan before anything moves: each proposed change with its direction
 * and the engine's reason, each one picked to start with and each one can be
 * left out, and nothing runs until the button is pressed. On a job that asks
 * before it deletes, the deletions start unpicked.
 */
export function PreviewPlan({ job, onDone }: { job: string; onDone: () => void }) {
  const { t } = useT()
  const [plan, setPlan] = useState<Plan | null>(null)
  const [error, setError] = useState<{ raw: string; failure?: Failure } | null>(null)
  const [unticked, setUnticked] = useState<Set<string>>(new Set())
  const [resolutions, setResolutions] = useState<Map<string, Resolution>>(new Map())
  const [flipped, setFlipped] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const reading = useReading(job)
  const { jobs, drives } = usePlaces()
  const config = jobs.find((j) => j.name === job)
  const [leftName, rightName] = config
    ? placesOf(config, drives, t).map((p) => p.name)
    : [t('side.left'), t('side.right')]
  // A one-way job never writes to its source, and a turned row would.
  const oneWay = config?.direction === 'leftToRight' || config?.direction === 'rightToLeft'
  const root = useRef<HTMLDivElement>(null)

  // The button that opened the plan is gone once it shows, which leaves the
  // focus nowhere, and Escape needs it in here.
  useEffect(() => {
    if (document.activeElement === document.body) root.current?.focus({ preventScroll: true })
  }, [])

  // Escape leaves while the focus is in the plan, except while a run is
  // starting or a bubble, list or window above takes the key for itself.
  function onKeyDown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || busy) return
    if (document.querySelector('[role="tooltip"], [role="dialog"], [role="menu"], [role="listbox"]')) return
    onDone()
  }
  const wrap = (children: ReactNode) => (
    <div ref={root} tabIndex={-1} onKeyDown={onKeyDown} className="@container flex flex-col gap-4 outline-none">
      {children}
    </div>
  )

  useEffect(() => {
    const leaving = new AbortController()
    setPlan(null)
    setError(null)
    setUnticked(new Set())
    setResolutions(new Map())
    setFlipped(new Set())
    api
      .plan(job, leaving.signal)
      .then((p) => {
        if (leaving.signal.aborted) return
        setPlan(p)
        setUnticked(toConfirm(p))
      })
      .catch((e: Error) => !leaving.signal.aborted && setError(failed(e)))
    return () => leaving.abort()
  }, [job])

  const everything = useMemo(() => (plan ? [...plan.actions, ...plan.dirs] : []), [plan])
  const ticked = useMemo(() => everything.filter((a) => !unticked.has(a.path)), [everything, unticked])
  const chosen = useMemo(() => ticked.map((a) => a.path), [ticked])
  const waiting = useMemo(() => (plan ? toConfirm(plan) : new Set<string>()), [plan])
  const turnable = useMemo(() => (oneWay ? [] : everything.filter(canFlip)), [everything, oneWay])
  const turns = useMemo(() => new Set(turnable), [turnable])

  const resolutionOf = (a: Action): Resolution => resolutions.get(a.path) ?? a.resolve ?? 'both'

  function toggle(path: string) {
    setUnticked((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  function turnTo(next: Set<string>) {
    setUnticked(leftOut(waiting, flipped, next, unticked))
    setFlipped(next)
  }

  function flip(path: string) {
    const next = new Set(flipped)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    turnTo(next)
  }

  // The page draws again on every event of any run, and its rows only where
  // something about them changed.
  const noTrash = config?.noTrash
  const row = useCallback(
    (a: Action) => (
      <li key={`${a.kind}:${a.path}`}>
        <Row
          action={a}
          ticked={!unticked.has(a.path)}
          waits={waiting.has(a.path)}
          onToggle={() => toggle(a.path)}
          resolution={resolutionOf(a)}
          onResolve={(next) => setResolutions((prev) => new Map(prev).set(a.path, next))}
          flipped={flipped.has(a.path)}
          onFlip={turns.has(a) ? () => flip(a.path) : undefined}
          firstFlip={a === turnable[0]}
          sides={[leftName, rightName]}
          noTrash={noTrash}
        />
      </li>
    ),
    [unticked, waiting, resolutions, flipped, turns, turnable, leftName, rightName, noTrash],
  )

  async function start() {
    setBusy(true)
    try {
      // An explicit list even when everything is ticked. The engine plans
      // afresh and holds each path to what its row showed, so a file that
      // changed in the meantime is left for the next run rather than done
      // differently.
      const shown = Object.fromEntries(
        ticked.map((a): [string, Shown] => [a.path, { kind: a.kind, from: a.from, to: a.to, versions: { left: a.left, right: a.right } }]),
      )
      const resolve = Object.fromEntries(ticked.filter((a) => a.kind === 'conflict').map((a) => [a.path, resolutionOf(a)]))
      const turnedPaths = ticked.filter((a) => flipped.has(a.path) && turns.has(a)).map((a) => a.path)
      await api.run(job, chosen, resolve, shown, turnedPaths)
      onDone()
    } catch (e) {
      setError(failed(e as Error))
    } finally {
      setBusy(false)
    }
  }

  // The way back shows on every state of the page, the error and the wait too.
  const back = (
    <div className="flex justify-end">
      <IconAction
        title={t('preview.back')}
        labelKey="preview.back"
        hint={t('preview.backHint')}
        hueIndex={1}
        onClick={onDone}
      />
    </div>
  )

  if (error) {
    return wrap(
      <>
        <FailureText raw={error.raw} failure={error.failure} className="text-statusFail" />
        {back}
      </>,
    )
  }
  if (!plan) {
    return wrap(
      <>
        <Empty>{t('preview.working')}</Empty>
        <JobProgress event={reading} waiting={t('progress.starting')} />
        {back}
      </>,
    )
  }

  const nothingToDo = everything.length === 0

  return wrap(
    <>
      {!nothingToDo && (
        <p className="text-subline text-stone-textMuted">
          {t('preview.explain')}
          {waiting.size > 0 && <> {t('preview.confirmDeletes')}</>}
        </p>
      )}
      {!nothingToDo && (
        <div
          data-testid="plan-sides"
          data-new="preview-sides"
          className="al-plan-bar al-plan-sides sticky top-0 z-10 -mx-3 -my-2 px-3 py-2 text-subline font-semibold"
        >
          <span className="truncate" title={leftName}>{leftName}</span>
          <span className="truncate" title={rightName}>{rightName}</span>
        </div>
      )}
      {nothingToDo ? (
        <Empty art="preview">{t('preview.nothing')}</Empty>
      ) : (
        <LongList items={everything} className="glim-selecting flex flex-col gap-3 @3xl:gap-1.5">
          {row}
        </LongList>
      )}
      <p className="text-subline text-stone-textMuted">
        {t('preview.unchanged', { count: plan.unchanged })}
        {plan.agreed > 0 && <> {' · '} {t('preview.identical', { count: plan.agreed })}</>}
        {!!plan.young && <> {' · '} {t('preview.young', { count: plan.young })}</>}
      </p>
      {plan.skipped.length > 0 && <Skips title={t('preview.skipped')} skips={plan.skipped} />}
      {/* An older engine on another machine does not send the list. */}
      {plan.passedOver?.length > 0 && <Skips title={t('preview.passedOver')} skips={plan.passedOver} />}
      <PlanActions>
        {turnable.length > 0 && (
          <div className="al-plan-answers">
            <IconAction
              title={t('preview.allLeft', { side: leftName })}
              labelKey="preview.allLeft"
              hint={t('preview.allHint', { side: leftName })}
              disabled={busy}
              onClick={() => turnTo(allTo(turnable, 'left', flipped, passedBy(waiting, unticked)))}
            />
            <IconAction
              title={t('preview.allRight', { side: rightName })}
              labelKey="preview.allRight"
              hint={t('preview.allHint', { side: rightName })}
              disabled={busy}
              onClick={() => turnTo(allTo(turnable, 'right', flipped, passedBy(waiting, unticked)))}
            />
          </div>
        )}
        <div className="al-plan-go flex flex-wrap items-center gap-2">
          {back}
          <Button
            label={
              busy
                ? t('preview.starting')
                : t('preview.run', { chosen: chosen.length, total: everything.length })
            }
            labelKey={busy ? 'preview.starting' : 'preview.run'}
            glyph={<IconPlay />}
            tone="accent"
            busy={busy}
            onClick={() => void start()}
            disabled={busy || nothingToDo || chosen.length === 0}
          />
        </div>
      </PlanActions>
    </>,
  )
}

/**
 * The buttons for the whole plan, stuck to the bottom of the page, so the
 * answers for every row and Run stay in reach however long the list is.
 */
function PlanActions({ children }: { children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null)
  useClearance(bar)
  return (
    <div ref={bar} data-testid="plan-actions" className="al-plan-bar sticky bottom-0 z-10 -mx-3 -mb-3 p-3">
      <div ref={watchButtonRowFit} className="glim-button-row gap-2">{children}</div>
    </div>
  )
}

/** How far the engine has read the job for its preview, from the event stream. */
function useReading(job: string): RunEvent | undefined {
  const [reading, setReading] = useState<RunEvent>()
  useEffect(() => {
    setReading(undefined)
    return api.watch((ev) => {
      if (ev.job !== job) return
      if (ev.phase === 'previewing') setReading(ev)
      else if (ev.phase === 'previewed') setReading(undefined)
    })
  }, [job])
  return reading
}

function Skips({ title, skips }: { title: string; skips: Skip[] }) {
  const reason = useReason()
  return (
    <SubCard title={title}>
      <LongList items={skips} className="flex flex-col gap-2">
        {(s) => (
          <li key={s.path} className="text-subline">
            <span className="font-medium">{s.path}</span>
            <span className="text-stone-textMuted">, {reason(s.reason)}</span>
          </li>
        )}
      </LongList>
    </SubCard>
  )
}

/**
 * One planned change: what each side holds, and between them the way it goes
 * with what the run does. In a narrow card the name stands above the two sides.
 */
function Row({
  action,
  ticked,
  waits,
  onToggle,
  resolution,
  onResolve,
  flipped,
  onFlip,
  firstFlip,
  sides,
  noTrash,
}: {
  action: Action
  ticked: boolean
  /** A deletion to confirm, which turning it around answers as well. */
  waits: boolean
  onToggle: () => void
  resolution: Resolution
  onResolve: (next: Resolution) => void
  flipped: boolean
  /** Turns the row around; absent where it has no direction to turn. */
  onFlip?: () => void
  /** The first row of the plan that turns, whose arrow carries the dot of what is new. */
  firstFlip: boolean
  sides: [string, string]
  /** The job keeps no trash for the version that gives way. */
  noTrash?: boolean
}) {
  const { t } = useT()
  const reason = useReason()
  const turn = flipped && !!onFlip
  const lanes = turn ? flippedLanes(action) : actionLanes(action)
  const clash = lanes.arrow === 'conflict'
  const name = actionName(action)
  // The side the run writes on. An answer to a conflict updates the side that gives way.
  const written = !ticked
    ? undefined
    : clash
      ? { left: 'right', right: 'left', both: undefined }[resolution]
      : dueSide(lanes)
  const does = clash ? 'update' : lanes.due
  const losing = clash || takesAway(does) ? written : undefined
  const between = !ticked ? t('preview.due.skipped') : clash ? t('conflict.title') : undefined
  const told = lanes.left || lanes.right
  const newer =
    clash && action.left && action.right
      ? new Date(action.left.mod) > new Date(action.right.mod)
        ? 'left'
        : 'right'
      : undefined
  const side = (at: 'left' | 'right') => (
    <SideFile
      at={at}
      file={fileOn(action, at)}
      mark={lanes[at]}
      due={written === at && does ? t(dueKey[does]) : undefined}
      newer={newer === at}
      losing={losing === at}
      faded={!ticked}
    />
  )

  return (
    // One tinted ground under a conflict's versions and answers shows they
    // settle that row and no other.
    <div
      role={clash ? 'group' : undefined}
      aria-label={clash ? `${t('conflict.title')}: ${name}` : undefined}
      className={clash ? '-mx-3 my-1.5 flex flex-col gap-3 rounded-card bg-statusWarnBg p-3' : undefined}
    >
      <div className="al-plan-row">
        <div data-part="pick" className="flex min-w-0 items-center gap-3">
          <SelectionMark checked={ticked} onPick={onToggle} label={t('job.pick', { path: name })} />
          <span className={`truncate text-subline font-medium @3xl:hidden ${ticked ? '' : 'opacity-50'}`} title={name}>
            {name}
          </span>
        </div>
        {side('left')}
        <Way
          arrow={ticked || waits ? lanes.arrow : 'none'}
          flip={onFlip && { name: t('preview.flip', { path: name }), on: turn, disabled: !ticked && !waits, onClick: onFlip }}
          isNew={firstFlip}
        />
        {(between || !told) && (
          <div data-part="note" className="text-center text-meta text-stone-textMuted [overflow-wrap:anywhere]">
            {between && <p data-due>{between}</p>}
            {!told && <p>{reason(action.reason)}</p>}
          </div>
        )}
        {side('right')}
      </div>
      {clash && ticked && <Answers resolution={resolution} onResolve={onResolve} sides={sides} noTrash={noTrash} />}
    </div>
  )
}

/** What one side holds of the file and what the run does there, tinted where it takes the file away. */
function SideFile({
  at,
  file,
  mark,
  due,
  newer,
  losing,
  faded,
}: {
  at: 'left' | 'right'
  file: ReturnType<typeof fileOn>
  mark?: Mark
  due?: string
  newer: boolean
  losing: boolean
  faded: boolean
}) {
  const { t, lang, locale } = useT()
  const cut = file ? file.path.lastIndexOf('/') : -1
  const folder = file && cut > 0 ? file.path.slice(0, cut) : ''
  const ground = losing ? 'bg-statusFailBg' : 'bg-stone-surface2'
  return (
    <div
      data-part={at}
      className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-control px-3 py-2 @3xl:flex-nowrap ${ground} ${faded ? 'opacity-50' : ''}`}
    >
      <div className="min-w-0 flex-1 basis-full @3xl:basis-0">
        {file && (
          <p
            // The old name of a rename, which the row's own name does not say.
            className={`truncate text-subline font-medium @3xl:block ${file.version ? 'hidden' : ''}`}
            title={file.path}
          >
            {file.path.slice(cut + 1)}
          </p>
        )}
        <p className="text-meta text-stone-textMuted">
          {folder && <span className="hidden @3xl:inline">{folder}{file?.version && ' · '}</span>}
          {file?.version && (
            <>
              <Num>{bytes(file.version.size, lang)}</Num>
              {' · '}
              <Num>{dayTime(file.version.mod, locale, (p) => t('list.when', p))}</Num>
            </>
          )}
          {!file && !mark && t('conflict.missing')}
        </p>
        {due && (
          <p data-due className={`text-meta font-medium ${losing ? 'text-statusFail' : 'text-stone-textSub'}`}>
            {due}
          </p>
        )}
      </div>
      {newer && <Badge tone="ok">{t('conflict.newer')}</Badge>}
      {mark && (
        <span data-mark className="al-plan-mark inline-flex">
          <Badge tone={mark === 'deleted' ? 'fail' : 'neutral'}>{t(markKey[mark])}</Badge>
        </span>
      )}
    </div>
  )
}

/**
 * The way a change goes, struck through for a row that is left out. Where the row can
 * be turned around the arrow is the button that turns it.
 */
function Way({
  arrow,
  flip,
  isNew,
}: {
  arrow: Lanes['arrow'] | 'none'
  flip?: { name: string; on: boolean; disabled: boolean; onClick: () => void }
  isNew: boolean
}) {
  const glyph = {
    toRight: <IconToRight className="h-4 w-4" />,
    toLeft: <IconToLeft className="h-4 w-4" />,
    conflict: <IconWarning className="h-5 w-5 text-statusWarn" />,
    none: <IconNotSynced className="h-5 w-5" />,
  }[arrow]
  const box = 'grid h-8 min-w-9 place-items-center rounded-control @3xl:min-w-14'
  return (
    <div data-part="way" data-way={arrow} className="grid place-items-center">
      {flip ? (
        <IconTipButton
          data-new={isNew ? 'preview-arrow' : undefined}
          tip={flip.name}
          ariaPressed={flip.on}
          disabled={flip.disabled}
          onClick={flip.onClick}
          className={`${box} transition-colors disabled:opacity-50 ${
            flip.on ? 'bg-accent text-accentContrast' : 'bg-stone-surface3 text-stone-text hover:bg-hover'
          }`}
        >
          {glyph}
        </IconTipButton>
      ) : (
        <span className={`${box} text-stone-textMuted`}>{glyph}</span>
      )}
    </div>
  )
}

/** The answers to a conflict, each side's under the version it keeps. */
function Answers({
  resolution,
  onResolve,
  sides,
  noTrash,
}: {
  resolution: Resolution
  onResolve: (next: Resolution) => void
  sides: [string, string]
  noTrash?: boolean
}) {
  const { t } = useT()
  const keep = (value: Resolution, label: string, labelKey: TranslationKey, hint: TranslationKey) => (
    <Button
      label={label}
      labelKey={labelKey}
      aria-label={label}
      tone={resolution === value ? 'accent' : 'neutral'}
      aria-pressed={resolution === value}
      className={value === 'both' ? 'al-plan-both' : undefined}
      onClick={() => onResolve(value)}
      after={
        // Reading the explanation must not choose the answer.
        <span className="inline-flex" onClick={(e) => e.stopPropagation()}>
          <InfoBubble tip={noTrash && value !== 'both' ? otherVersionText(t, true) : t(hint)} onAccent />
        </span>
      }
    />
  )
  return (
    <div className="al-plan-answers">
      {keep('left', t('conflict.keepSide', { side: sides[0] }), 'conflict.answerLeft', 'conflict.chosenHint')}
      {keep('both', t('conflict.answerBoth'), 'conflict.answerBoth', 'conflict.keepBothHint')}
      {keep('right', t('conflict.keepSide', { side: sides[1] }), 'conflict.answerRight', 'conflict.chosenHint')}
    </div>
  )
}

/** One side's version of a file both sides changed, as the preview and the conflicts tab show it. */
export function Version({ side, version, newer }: { side: string; version?: SideVersion; newer: boolean }) {
  const { t, lang, locale } = useT()
  if (!version) {
    return (
      <div className="text-subline text-stone-textMuted">
        {side}: {t('conflict.missing')}
      </div>
    )
  }
  return (
    <div>
      <div className="flex items-center gap-2">
        <span className="glim-eyebrow">{side}</span>
        {newer && <Badge tone="ok">{t('conflict.newer')}</Badge>}
      </div>
      <p className="mt-1 truncate font-mono text-subline" title={version.path}>
        {version.path}
      </p>
      <p className="mt-0.5 text-subline text-stone-textMuted">
        {t('conflict.size')}: <Num>{bytes(version.size, lang)}</Num>
        {' · '}
        {t('conflict.changed')}: <Num>{dayTime(version.mod, locale, (p) => t('list.when', p))}</Num>
      </p>
    </div>
  )
}
