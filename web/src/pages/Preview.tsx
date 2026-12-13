import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'

import { FailureText } from '../components/FailureText'
import { JobProgress } from '../components/JobProgress'
import { Empty, Num, Rows, Rule } from '../components/Shell'
import { SelectionMark } from '../components/SelectionMark'
import { IconPlay, IconPreview } from '../components/glyphs'
import { Card } from '../lib/glimstone/Card'
import { Badge } from '../lib/glimstone/Badge'
import { Button } from '../lib/glimstone/Button'
import { IconAction } from '../components/IconAction'
import { InfoBubble } from '../lib/glimstone/InfoBubble'
import { SubCard } from '../lib/glimstone/SubCard'
import { Selector } from '../components/Selector'
import { actionName } from '../lib/actionName'
import { actionLanes, arrowGlyph, markKey, type Lanes, type Mark } from '../lib/actionLanes'
import { kindKey, moveWay } from '../lib/actionWay'
import { dayTime } from '../lib/dayTime'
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
import { useReason, useT } from '../lib/i18n'
import { usePlaces } from '../lib/places'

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
 * left out, and nothing runs until the button is pressed.
 */
export function PreviewPlan({ job, onDone }: { job: string; onDone: () => void }) {
  const { t } = useT()
  const [plan, setPlan] = useState<Plan | null>(null)
  const [error, setError] = useState<{ raw: string; failure?: Failure } | null>(null)
  const [unticked, setUnticked] = useState<Set<string>>(new Set())
  const [resolutions, setResolutions] = useState<Record<string, Resolution>>({})
  const [busy, setBusy] = useState(false)
  const reading = useReading(job)
  const { jobs, drives } = usePlaces()
  const config = jobs.find((j) => j.name === job)
  const [leftName, rightName] = config
    ? placesOf(config, drives, t).map((p) => p.name)
    : [t('side.left'), t('side.right')]
  // Wide enough for the longer name, so the heading reads in full, and capped
  // so two long names still leave the file its room.
  const lane = { '--lane': `${Math.min(Math.max(leftName.length, rightName.length, 10) + 1, 22)}ch` } as CSSProperties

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
    <div ref={root} tabIndex={-1} onKeyDown={onKeyDown} className="flex flex-col gap-4 outline-none">
      {children}
    </div>
  )

  useEffect(() => {
    const leaving = new AbortController()
    setPlan(null)
    setError(null)
    setUnticked(new Set())
    setResolutions({})
    api
      .plan(job, leaving.signal)
      .then((p) => !leaving.signal.aborted && setPlan(p))
      .catch((e: Error) => !leaving.signal.aborted && setError(failed(e)))
    return () => leaving.abort()
  }, [job])

  const everything = useMemo(() => (plan ? [...plan.actions, ...plan.dirs] : []), [plan])
  const ticked = useMemo(() => everything.filter((a) => !unticked.has(a.path)), [everything, unticked])
  const chosen = useMemo(() => ticked.map((a) => a.path), [ticked])

  function toggle(path: string) {
    setUnticked((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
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
      await api.run(job, chosen, resolutions, shown)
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        {back}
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
      {nothingToDo ? (
        <Empty glyph={<IconPreview />}>{t('preview.nothing')}</Empty>
      ) : (
        <>
          <p className="mb-2 flex items-center gap-1.5 text-subline text-stone-textMuted">
            {t('preview.explain')}
          </p>
          <div style={lane}>
            <div className="flex flex-wrap sm:flex-nowrap">
              <LaneGrid testId="plan-sides" className="text-subline font-medium text-stone-textMuted" left={leftName} right={rightName} />
            </div>
            <Rows className="glim-selecting flex flex-col">
              {everything.map((a, i) => (
                <li key={`${a.kind}:${a.path}`}>
                  {i > 0 && <Rule />}
                  <Row
                    action={a}
                    ticked={!unticked.has(a.path)}
                    onToggle={() => toggle(a.path)}
                    resolution={resolutions[a.path] ?? a.resolve ?? 'both'}
                    onResolve={(next) => setResolutions((prev) => ({ ...prev, [a.path]: next }))}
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
  onToggle,
  resolution,
  onResolve,
  sides,
}: {
  action: Action
  ticked: boolean
  onToggle: () => void
  resolution: Resolution
  onResolve: (next: Resolution) => void
  sides: [string, string]
}) {
  const { t } = useT()
  const reason = useReason()

  return (
    <div className="py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:flex-nowrap">
        <SelectionMark checked={ticked} onPick={onToggle} label={t('job.pick', { path: actionName(action) })} />

        <Badge tone={tone[action.kind] ?? 'neutral'}>{t(kindKey(action))}</Badge>

        <span className={`min-w-0 flex-1 truncate text-subline ${ticked ? '' : 'opacity-50'}`} title={actionName(action)}>
          {actionName(action)}
        </span>

        {action.kind === 'move' && (
          <span className="hidden min-w-0 truncate text-subline text-stone-textMuted sm:inline">{moveWay(action)}</span>
        )}
        <span className="hidden shrink-0 text-subline text-stone-textMuted md:inline">{reason(action.reason)}</span>
        <ActionLanes lanes={actionLanes(action)} />
      </div>

      {action.kind === 'conflict' && ticked && (
        <Conflict action={action} resolution={resolution} onResolve={onResolve} sides={sides} />
      )}
    </div>
  )
}

function ActionLanes({ lanes }: { lanes: Lanes }) {
  const { t } = useT()
  const word = (mark?: Mark) => (mark ? t(markKey[mark]) : '')
  return (
    <LaneGrid
      className="text-subline"
      left={word(lanes.left)}
      way={arrowGlyph[lanes.arrow]}
      wayClass={lanes.arrow === 'conflict' ? 'font-semibold text-statusFail' : 'text-stone-textMuted'}
      right={word(lanes.right)}
    />
  )
}

/**
 * One column per side with the way between them. The heading and every row
 * share the widths, so a long plan reads down the columns. On a narrow screen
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
  left: string
  right: string
  way?: string
  wayClass?: string
  className: string
  testId?: string
}) {
  return (
    <div
      data-testid={testId}
      className={`grid shrink-0 basis-full grid-cols-[var(--lane)_1.5rem_var(--lane)] items-center pl-[2.6rem] sm:ml-auto sm:basis-auto sm:pl-0 ${className}`}
    >
      <span data-lane="left" className="truncate text-right" title={left}>
        {left}
      </span>
      <span data-lane="way" className={`text-center ${wayClass}`}>
        {way}
      </span>
      <span data-lane="right" className="truncate" title={right}>
        {right}
      </span>
    </div>
  )
}

/**
 * The two versions side by side, with the size and time that settle most
 * conflicts, and the choice of what to keep.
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

  return (
    <div className="ml-[2.6rem] mt-2 flex flex-col gap-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <Version side={sides[0]} version={action.left} newer={leftNewer} />
        <Version side={sides[1]} version={action.right} newer={!leftNewer && !!action.right} />
      </div>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Selector<Resolution>
            scale="small"
            label={t('conflict.title')}
            value={resolution}
            onChange={onResolve}
            options={[
              { value: 'both', label: t('conflict.keepBoth') },
              { value: 'left', label: t('conflict.keepLeft') },
              { value: 'right', label: t('conflict.keepRight') },
            ]}
          />
        </div>
        <InfoBubble tip={resolution === 'both' ? t('conflict.keepBothHint') : t('conflict.chosenHint')} />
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
