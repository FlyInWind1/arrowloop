import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'

import { FailureText } from '../components/FailureText'
import { JobProgress } from '../components/JobProgress'
import { Empty, Num, Rows, Rule } from '../components/Shell'
import { SelectionMark } from '../components/SelectionMark'
import { IconPlay } from '../components/glyphs'
import { Card } from '../lib/glimstone/Card'
import { Badge } from '../lib/glimstone/Badge'
import { Button } from '../lib/glimstone/Button'
import { IconAction } from '../components/IconAction'
import { IconTipButton } from '../lib/glimstone/IconTipButton'
import { InfoBubble } from '../lib/glimstone/InfoBubble'
import { SubCard } from '../lib/glimstone/SubCard'
import { actionName } from '../lib/actionName'
import { actionLanes, arrowGlyph, dueKey, laneWords, markKey, type Lanes } from '../lib/actionLanes'
import { kindKey, moveWay } from '../lib/actionWay'
import { leftOut, passedBy, toConfirm } from '../lib/confirmDeletes'
import { dayTime } from '../lib/dayTime'
import { allTo, canFlip, flipEffect, flippedLanes, turned } from '../lib/flip'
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

/** What the engine said, with the kind of failure where it named one. */
function failed(e: Error): { raw: string; failure?: Failure } {
  return { raw: e.message, failure: e instanceof ApiError ? e.failure : undefined }
}

const laneKeys = [...Object.values(markKey), ...Object.values(dueKey)]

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
  const [resolutions, setResolutions] = useState<Record<string, Resolution>>({})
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
  // Wide enough for the longer name and for every word a column can show, so
  // turning a row never shifts the table, and capped so two long names still
  // leave the file its room.
  const widest = Math.max(leftName.length, rightName.length, 10, ...laneKeys.map((key) => t(key).length))
  const lane = { '--lane': `${Math.min(widest + 1, 22)}ch` } as CSSProperties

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
    setResolutions({})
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

  async function start() {
    setBusy(true)
    try {
      // An explicit list even when everything is ticked. The engine plans
      // afresh and holds each path to what its row showed, so a file that
      // changed in the meantime is left for the next run rather than done
      // differently.
      const shown: Record<string, Shown> = {}
      for (const a of ticked) shown[a.path] = { kind: a.kind, from: a.from, to: a.to }
      const turnedPaths = ticked.filter((a) => flipped.has(a.path) && turnable.includes(a)).map((a) => a.path)
      await api.run(job, chosen, resolutions, shown, turnedPaths)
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
        {back}
        <FailureText raw={error.raw} failure={error.failure} className="text-statusFail" />
      </>,
    )
  }
  if (!plan) {
    return wrap(
      <>
        {back}
        <Empty>{t('preview.working')}</Empty>
        <JobProgress event={reading} waiting={t('progress.starting')} />
      </>,
    )
  }

  const nothingToDo = everything.length === 0

  return wrap(
    <>
      {/* Stuck to the top of the page, so the answers for every row and Run
          stay in reach however far down the rows are read. */}
      <div data-testid="plan-actions" className="al-plan-actions sticky top-0 z-10 -my-2 flex flex-wrap items-center gap-2 py-2">
        {back}
        {turnable.length > 0 && (
          <div className="order-last grid basis-full gap-2 @2xl:grid-cols-2 @5xl:order-none @5xl:ml-auto @5xl:flex @5xl:basis-auto">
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
        <div className={turnable.length > 0 ? 'ml-auto @5xl:ml-0' : 'ml-auto'}>
          <Button
            label={
              busy
                ? t('preview.starting')
                : t('preview.run', { chosen: chosen.length, total: everything.length })
            }
            labelKey={busy ? 'preview.starting' : 'preview.run'}
            glyph={<IconPlay />}
            variant="icon"
            busy={busy}
            onClick={() => void start()}
            disabled={busy || nothingToDo || chosen.length === 0}
          />
        </div>
      </div>
      {nothingToDo ? (
        <Empty art="preview">{t('preview.nothing')}</Empty>
      ) : (
        <>
          <p className="mb-2 flex items-center gap-1.5 text-subline text-stone-textMuted">
            {t('preview.explain')}
            {waiting.size > 0 && <> {t('preview.confirmDeletes')}</>}
          </p>
          <div style={lane}>
            <div className="flex flex-wrap @3xl:flex-nowrap">
              <LaneGrid testId="plan-sides" className="text-subline font-medium text-stone-textMuted" left={leftName} right={rightName} />
            </div>
            <Rows className="glim-selecting flex flex-col">
              {everything.map((a, i) => (
                <li key={`${a.kind}:${a.path}`}>
                  {i > 0 && <Rule />}
                  <Row
                    action={a}
                    ticked={!unticked.has(a.path)}
                    waits={waiting.has(a.path)}
                    onToggle={() => toggle(a.path)}
                    resolution={resolutions[a.path] ?? a.resolve ?? 'both'}
                    onResolve={(next) => setResolutions((prev) => ({ ...prev, [a.path]: next }))}
                    flipped={flipped.has(a.path)}
                    onFlip={turnable.includes(a) ? () => flip(a.path) : undefined}
                    sides={[leftName, rightName]}
                  />
                </li>
              ))}
            </Rows>
          </div>
        </>
      )}
      <p className="text-subline text-stone-textMuted">
        {t('preview.unchanged', { count: plan.unchanged })}
        {plan.agreed > 0 && <> {' · '} {t('preview.identical', { count: plan.agreed })}</>}
        {!!plan.young && <> {' · '} {t('preview.young', { count: plan.young })}</>}
      </p>
      {plan.skipped.length > 0 && <Skips title={t('preview.skipped')} skips={plan.skipped} />}
      {/* An older engine on another machine does not send the list. */}
      {plan.passedOver?.length > 0 && <Skips title={t('preview.passedOver')} skips={plan.passedOver} />}
    </>,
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
      <ul className="flex flex-col gap-2">
        {skips.map((s) => (
          <li key={s.path} className="text-subline">
            <span className="font-medium">{s.path}</span>
            <span className="text-stone-textMuted">, {reason(s.reason)}</span>
          </li>
        ))}
      </ul>
    </SubCard>
  )
}

/**
 * A proposed change is waiting, so it takes the neutral hue; the accent is
 * for the Run button alone. Kinds that can cost a file or a version wear the
 * fault hue. A relocate lands its file on the other side, so it stays neutral.
 */
const tone = {
  copy: 'neutral',
  relocate: 'neutral',
  move: 'neutral',
  mkdir: 'neutral',
  conflict: 'fail',
  delete: 'fail',
  rmdir: 'fail',
} as const

function Row({
  action,
  ticked,
  waits,
  onToggle,
  resolution,
  onResolve,
  flipped,
  onFlip,
  sides,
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
  sides: [string, string]
}) {
  const { t } = useT()
  const reason = useReason()
  const turn = flipped && !!onFlip
  const done = turn ? turned(action) : action
  const effect = turn ? flipEffect(action) : undefined
  // A conflict's versions and answers stand under its row, and one tinted
  // ground under all of them shows they settle that row and no other.
  const clash = action.kind === 'conflict'

  return (
    <div
      role={clash ? 'group' : undefined}
      aria-label={clash ? `${t('conflict.title')}: ${actionName(action)}` : undefined}
      className={clash ? '-mx-3 my-1.5 rounded-card bg-statusWarnBg px-3 py-2.5' : 'py-2.5'}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 @3xl:flex-nowrap">
        <SelectionMark checked={ticked} onPick={onToggle} label={t('job.pick', { path: actionName(action) })} />

        <Badge tone={tone[done.kind] ?? 'neutral'}>{t(kindKey(done))}</Badge>

        <span className={`min-w-0 flex-1 truncate text-subline ${ticked ? '' : 'opacity-50'}`} title={actionName(action)}>
          {actionName(action)}
        </span>

        <span className="hidden shrink-0 text-subline text-stone-textMuted @5xl:inline">{reason(action.reason)}</span>
        <ActionLanes
          lanes={turn ? flippedLanes(action) : actionLanes(action)}
          flip={
            onFlip && {
              name: t('preview.flip', { path: actionName(action) }),
              on: turn,
              disabled: !ticked && !waits,
              onClick: onFlip,
            }
          }
        />
      </div>

      {done.kind === 'move' && (
        <p className="truncate pl-[2.6rem] text-subline text-stone-textMuted">{moveWay(done)}</p>
      )}

      {effect && (
        <p className={`pl-[2.6rem] text-subline ${effect.effect === 'trash' ? 'text-statusFail' : 'text-stone-textMuted'}`}>
          {t(effect.effect === 'trash' ? 'preview.flippedTrash' : 'preview.flippedRestore', {
            side: sides[effect.side === 'left' ? 0 : 1],
          })}
        </p>
      )}

      {action.kind === 'conflict' && ticked && (
        <Conflict action={action} resolution={resolution} onResolve={onResolve} sides={sides} />
      )}
    </div>
  )
}

/**
 * The marks and the arrow of one row. Where the row can be turned around the
 * arrow is the button that turns it, so the control sits on what it changes.
 */
function ActionLanes({
  lanes,
  flip,
}: {
  lanes: Lanes
  flip?: { name: string; on: boolean; disabled: boolean; onClick: () => void }
}) {
  const { t } = useT()
  // What happened stays in the text's colour, and what the run is about to do
  // stands under it a step quieter, wrapping where a language says it at length.
  const words = (side: 'left' | 'right') => {
    const { mark, due } = laneWords(lanes, side)
    return (
      <>
        {mark && (
          <span data-word className="block truncate">
            {t(mark)}
          </span>
        )}
        {due && (
          <span data-word data-due={lanes.due} className="block whitespace-normal text-stone-textSub">
            {t(due)}
          </span>
        )}
      </>
    )
  }
  const arrow = arrowGlyph[lanes.arrow]
  return (
    <LaneGrid
      className="text-subline"
      left={words('left')}
      way={
        flip ? (
          <IconTipButton
            tip={flip.name}
            ariaPressed={flip.on}
            disabled={flip.disabled}
            onClick={flip.onClick}
            className={`h-6 w-6 rounded-full transition-colors disabled:opacity-50 ${
              flip.on ? 'bg-stone-surface3 font-semibold text-stone-text' : 'hover:bg-hover'
            }`}
          >
            {arrow}
          </IconTipButton>
        ) : (
          arrow
        )
      }
      wayClass={lanes.arrow === 'conflict' ? 'font-semibold text-statusFail' : 'text-stone-textMuted'}
      right={words('right')}
    />
  )
}

/**
 * One column per side with the way between them. The heading and every row
 * share the widths, so a long plan reads down the columns. In a narrow card
 * the columns drop under the file name, still lined up with the heading.
 */
function LaneGrid({
  left,
  right,
  way = '',
  wayClass = '',
  className,
  testId,
}: {
  left: ReactNode
  right: ReactNode
  way?: ReactNode
  wayClass?: string
  className: string
  testId?: string
}) {
  return (
    <div
      data-testid={testId}
      className={`grid shrink-0 basis-full grid-cols-[minmax(0,var(--lane))_1.75rem_minmax(0,var(--lane))] items-center gap-x-1.5 pl-[2.6rem] @3xl:ml-auto @3xl:basis-auto @3xl:pl-0 ${className}`}
    >
      <span data-lane="left" className="truncate text-right" title={typeof left === 'string' ? left : undefined}>
        {left}
      </span>
      <span data-lane="way" className={`text-center ${wayClass}`}>
        {way}
      </span>
      <span data-lane="right" className="truncate" title={typeof right === 'string' ? right : undefined}>
        {right}
      </span>
    </div>
  )
}

/**
 * A panel per side with the size and time that settle most conflicts, and the
 * three answers below them, laid out like the conflicts page.
 */
function Conflict({
  action,
  resolution,
  onResolve,
  sides,
}: {
  action: Action
  resolution: Resolution
  onResolve: (next: Resolution) => void
  sides: [string, string]
}) {
  const { t } = useT()
  const leftNewer =
    action.left && action.right ? new Date(action.left.mod) > new Date(action.right.mod) : false
  const keep = (value: Resolution, label: string, labelKey: TranslationKey, place: string) => (
    <Button
      label={label}
      labelKey={labelKey}
      tone={resolution === value ? 'accent' : 'neutral'}
      aria-pressed={resolution === value}
      className={`glim-btn-wrap ${place}`}
      onClick={() => onResolve(value)}
    />
  )

  return (
    <div data-new="preview-conflict" className="ml-[2.6rem] mt-2 flex flex-col gap-3">
      <div className="grid gap-3 @md:grid-cols-2">
        {(['left', 'right'] as const).map((side, i) => (
          <div key={side} className="rounded-card bg-stone-surface2 p-4">
            <Version side={sides[i]} version={action[side]} newer={side === 'left' ? leftNewer : !leftNewer && !!action.right} />
          </div>
        ))}
      </div>
      <div className="grid gap-2 @md:grid-cols-[1fr_auto_1fr] @md:items-center">
        {keep('left', t('conflict.keepSide', { side: sides[0] }), 'conflict.answerLeft', '@md:justify-self-start')}
        <span className="flex items-center gap-2 @md:relative @md:justify-self-center">
          {keep('both', t('conflict.answerBoth'), 'conflict.answerBoth', 'flex-1')}
          {/* Out of the flow, so the button itself takes the middle. */}
          <span className="@md:absolute @md:start-full @md:ms-2">
            <InfoBubble tip={resolution === 'both' ? t('conflict.keepBothHint') : t('conflict.chosenHint')} />
          </span>
        </span>
        {keep('right', t('conflict.keepSide', { side: sides[1] }), 'conflict.answerRight', '@md:justify-self-end')}
      </div>
    </div>
  )
}

/** One side's version of a file both sides changed, as the preview and the conflicts tab show it. */
export function Version({ side, version, newer }: { side: string; version?: SideVersion; newer: boolean }) {
  const { t, locale } = useT()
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
        {t('conflict.size')}: <Num>{bytes(version.size)}</Num>
        {' · '}
        {t('conflict.changed')}: <Num>{dayTime(version.mod, locale, (p) => t('list.when', p))}</Num>
      </p>
    </div>
  )
}

/** A readable size in binary steps, as file managers show it. */
function bytes(n: number): string {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let value = n
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`
}
