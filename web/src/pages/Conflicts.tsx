import { useRef, useState, type ReactNode } from 'react'

import { JobChip } from '../components/JobChip'
import { FilterChoice, ListHead, ListSearch, Narrowed, type Head, type ListSort } from '../components/ListHead'
import { Menu } from '../components/Menu'
import { PageActions } from '../components/PageActions'
import { Tiles } from '../components/Tiles'
import { IconConflict } from '../components/glyphs'
import { Empty, Num, Stack } from '../components/Shell'
import { Since } from '../components/Since'
import { Badge } from '../lib/glimstone/Badge'
import { Button } from '../lib/glimstone/Button'
import { Card } from '../lib/glimstone/Card'
import { ConfirmWindow } from '../components/ConfirmWindow'
import { ApiError, api, type ConflictListing, type Job, type OpenConflict, type Resolution, type SideVersion } from '../lib/api'
import { bytes } from '../lib/bytes'
import { CONFLICT_KINDS, conflictKey, conflictKind, decisionsByJob, newerSide, type ConflictKind } from '../lib/conflicts'
import { matchesQuery } from '../lib/fold'
import { sideName } from '../lib/entryLabel'
import { failureLine } from '../lib/failure'
import { Unchecked } from './Trash'
import { useT, type TranslationKey } from '../lib/i18n'
import { jobNamesInOrder } from '../lib/jobOrder'
import { useLive } from '../lib/live'
import { usePlaces } from '../lib/places'
import { useToast } from '../lib/toast'

/** The three answers for every conflict shown, in the order of the sides they keep. */
const CHOICES: { keep: Resolution; all: TranslationKey }[] = [
  { keep: 'left', all: 'conflicts.allLeft' },
  { keep: 'both', all: 'conflicts.allBoth' },
  { keep: 'right', all: 'conflicts.allRight' },
]

/** The answer that keeps one side, for its glyph. */
const KEEP_SIDE: Record<'left' | 'right', TranslationKey> = {
  left: 'conflict.answerLeft',
  right: 'conflict.answerRight',
}

/** What the engine says caused a conflict, in a sentence, keyed by its reason code. */
const WHY: Record<string, TranslationKey> = {
  changedBoth: 'conflict.why.changedBoth',
  appearedDiffer: 'conflict.why.appearedDiffer',
}

/**
 * Every conflict a run kept both versions of that nobody has decided, a card
 * each. A card says which file it is, which job found it and why, and sets the
 * two sides next to each other, each with a button that keeps it; under them
 * a third keeps both files. A choice runs the job's decision at once, and the
 * version that loses goes to the trash, so a wrong click is undone from there.
 * From two conflicts up, one answer for all of them waits in the corner and
 * asks first, naming how many it decides. The sort row over the cards sorts by
 * file or by when the conflict was found and filters by job, and typing
 * searches the paths.
 */
export function Conflicts({
  listing,
  job,
  onJob,
  onChanged,
  onCheck,
}: {
  /** Null until the first answer arrives. */
  listing: ConflictListing | null
  /** The job the address narrows the page to, empty for every job. */
  job: string
  /** Narrows the page to another job, by changing the address. */
  onJob: (job: string) => void
  /** Asks for a job's conflicts and trash again after something was decided. */
  onChanged: (job: string) => void
  /** Reads a job's conflicts with its VPN brought up, for a job left unchecked. */
  onCheck: (job: string) => void
}) {
  const { t, lang } = useT()
  const push = useToast()
  const live = useLive()
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [asking, setAsking] = useState<(typeof CHOICES)[number] | null>(null)
  const [sort, setSort] = useState<ListSort>({ by: 'file', dir: 'asc' })
  const [query, setQuery] = useState('')
  // The kind a tile picked, empty for every kind.
  const [tile, setTile] = useState<ConflictKind | ''>('')
  // The job the head's filter picked, empty for every job.
  const [only, setOnly] = useState('')
  const area = useRef<HTMLDivElement>(null)

  const searching = query.trim() !== ''
  const waiting = (listing?.conflicts ?? []).filter((c) => !job || c.job === job)
  const jobs = jobNamesInOrder(
    waiting.map((c) => c.job),
    live.jobs.map((j) => j.name),
  )
  const picked = jobs.includes(only) ? only : ''
  const ofJob = waiting.filter((c) => !picked || c.job === picked)
  const shown = ofJob.filter((c) => (!tile || conflictKind(c) === tile) && (!searching || matchesQuery(query, [c.plain])))
  const counted = (count: number) => ({ count, detail: t('conflicts.waiting', { count }) })
  const narrowing = [
    ...(picked ? [t('list.onlyJob', { job: picked })] : []),
    ...(searching ? [t('list.searched', { q: query.trim() })] : []),
  ]
  const sign = sort.dir === 'asc' ? 1 : -1
  const sorted = [...shown].sort((a, b) => sign * (sort.by === 'found' ? Date.parse(a.at) - Date.parse(b.at) : a.plain.localeCompare(b.plain)))
  const unread = (listing?.unread ?? []).filter((u) => !job || u.job === job)

  async function decide(rows: OpenConflict[], keep: Resolution) {
    setBusy(new Set(rows.map(conflictKey)))
    let decided = 0
    for (const [name, decisions] of decisionsByJob(rows, keep)) {
      try {
        const { run } = await api.decide(name, decisions)
        decided += decisions.length - run.Skipped
        if (run.Skipped > 0) push(t('conflicts.skipped', { count: run.Skipped }), 'fail')
      } catch (e) {
        push(e instanceof ApiError && e.status === 409 ? t('conflicts.running', { job: name }) : (e as Error).message, 'fail')
      }
      onChanged(name)
    }
    if (decided > 0) push(t('conflicts.decided', { count: decided }))
    setBusy(new Set())
  }

  const heads: Head[] = [
    { id: 'file', label: t('list.head.file'), className: 'min-w-0 flex-1', sorts: true },
    {
      id: 'job',
      label: t('history.filterJob'),
      className: 'shrink-0',
      filter: {
        active: picked !== '',
        panel: (
          <FilterChoice
            label={t('history.filterJob')}
            value={picked}
            onChange={setOnly}
            options={[{ value: '', label: t('history.allJobs') }, ...jobs.map((n) => ({ value: n, label: n }))]}
          />
        ),
      },
    },
    { id: 'found', label: t('conflict.metAt'), className: 'shrink-0', end: true, sorts: true },
  ]
  return (
    <Stack>
      <JobChip job={job} onClear={() => onJob('')} />

      {listing === null ? (
        <Card title={t('nav.conflicts')} hueIndex={0}>
          <Empty>{t('history.working')}</Empty>
        </Card>
      ) : waiting.length === 0 && unread.length === 0 ? (
        <Card title={t('nav.conflicts')} hueIndex={0} hint={t('conflicts.hint')}>
          <Empty art="conflicts">{job ? t('conflicts.noneInJob') : t('conflicts.none')}</Empty>
        </Card>
      ) : (
        <>
          <div data-new="tile-rows">
            <Tiles
              label={t('nav.conflicts')}
              glyph={<IconConflict />}
              tiles={[
                { id: '' as const, label: t('conflicts.all'), ...counted(ofJob.length) },
                ...CONFLICT_KINDS.map(({ kind, label }) => ({ id: kind, label: t(label), ...counted(ofJob.filter((c) => conflictKind(c) === kind).length) })),
              ]}
              chosen={tile}
              onChoose={setTile}
            >
              <Narrowed
                what={narrowing}
                onClear={() => {
                  setOnly('')
                  setQuery('')
                }}
              />
            </Tiles>
          </div>
          {/* The sort row stands over the cards with the cards' inset, so each
              head lines up with what it sorts. */}
          <div ref={area} tabIndex={-1} className="relative flex flex-col gap-3 outline-none">
            <ListSearch value={query} onChange={setQuery} placeholder={t('history.pathHint')} area={area} />
            <ListHead heads={heads} sort={sort} onSort={setSort} page="conflicts" search className="px-5" />
            {sorted.length === 0 && waiting.length > 0 && (
              <Card hueIndex={1}>
                <Empty art="conflicts">{searching ? t('jobs.historyNoMatch', { q: query.trim() }) : t('list.noneShown')}</Empty>
              </Card>
            )}
            <ul data-new="conflict-cards" className="flex flex-col gap-4">
              {sorted.map((c, i) => {
                const key = conflictKey(c)
                return (
                  <ConflictCard
                    key={key}
                    hue={i + 1}
                    conflict={c}
                    job={live.jobs.find((j) => j.name === c.job)}
                    busy={busy.has(key)}
                    idle={busy.size === 0}
                    onDecide={(keep) => void decide([c], keep)}
                  />
                )
              })}
            </ul>
          </div>
        </>
      )}

      {unread.map((u, i) => (
        <Card key={u.job} title={u.job} hueIndex={sorted.length + 1 + i}>
          {u.unchecked ? (
            <Unchecked onCheck={() => onCheck(u.job)} />
          ) : (
            <p className="text-subline text-statusFail [overflow-wrap:anywhere]">
              {t('conflicts.unread', { job: u.job, error: failureLine(u.error, u.failure, t, lang) })}
            </p>
          )}
        </Card>
      ))}

      {asking && (
        <ConfirmWindow
          title={t(asking.all)}
          message={t('conflicts.allConfirm', { count: shown.length }) + ' ' + t('conflicts.chooseHint')}
          confirmLabel={t(asking.all)}
          confirmLabelKey={asking.all}
          cancelLabel={t('confirm.cancel')}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            void decide(shown, asking.keep)
            setAsking(null)
          }}
        />
      )}

      {/* One answer for every conflict shown; for a single conflict the card's
          own buttons say the same. */}
      {shown.length > 1 && (
        <PageActions>
          <Menu
            label={t('list.more')}
            labelKey="list.more"
            corner
            items={CHOICES.map((choice) => ({
              label: t(choice.all),
              labelKey: choice.all,
              disabled: busy.size > 0,
              onSelect: () => setAsking(choice),
            }))}
          />
        </PageActions>
      )}
    </Stack>
  )
}

/**
 * One conflict, readable without opening anything: the file, which job found
 * it and why, and each side's version with its own button that keeps it, the
 * newer side lit and what differs between them marked. Keeping both stands
 * under the two.
 */
function ConflictCard({
  hue,
  conflict: c,
  job,
  busy,
  idle,
  onDecide,
}: {
  hue: number
  conflict: OpenConflict
  job?: Job
  busy: boolean
  /** False while any decision is under way, so two cannot race for one job. */
  idle: boolean
  onDecide: (keep: Resolution) => void
}) {
  const { t } = useT()
  const { drives } = usePlaces()
  const newer = newerSide(c)
  const sideLabel = (side: 'left' | 'right') => t(side === 'left' ? 'edit.left' : 'edit.right')
  const places = { left: job && sideName(job.left, drives), right: job && sideName(job.right, drives) }
  const differs = { size: c.left.size !== c.right.size, mod: Date.parse(c.left.mod) !== Date.parse(c.right.mod) }
  return (
    <li>
      <Card hueIndex={hue}>
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span dir="ltr" className="min-w-0 basis-full text-start font-mono text-section font-semibold text-stone-text [overflow-wrap:anywhere] sm:basis-0 sm:flex-1">
                {c.plain}
              </span>
              <span className="shrink-0 text-subline text-stone-textMuted">
                {c.job} · {t('conflict.metAt')} <Since when={c.at} />
              </span>
            </div>
            <p className="text-body text-stone-textSub">{t(WHY[c.why ?? ''] ?? 'conflict.why.unknown')}</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {(['left', 'right'] as const).map((side) => (
              <div
                key={side}
                data-new="conflict-side"
                className={`flex flex-col justify-between gap-4 rounded-card p-4 ${
                  newer === side ? 'bg-accentSoft' : 'bg-stone-surface2'
                }`}
              >
                <SideHolds label={sideLabel(side)} place={places[side]} version={c[side]} newer={newer === side} differs={differs} />
                <Button
                  label={t('conflict.keepThis')}
                  labelKey={KEEP_SIDE[side]}
                  title={t('conflict.keepSide', { side: places[side] ?? sideLabel(side) })}
                  tone={newer === side ? 'accent' : 'neutral'}
                  busy={busy}
                  disabled={!idle}
                  className="glim-btn-wrap w-full"
                  onClick={() => onDecide(side)}
                />
              </div>
            ))}
          </div>

          <div className="flex flex-col items-center gap-2">
            <Button
              label={t('conflict.answerBoth')}
              labelKey="conflict.answerBoth"
              busy={busy}
              disabled={!idle}
              className="glim-btn-wrap"
              onClick={() => onDecide('both')}
            />
            <span className="text-center text-subline text-stone-textMuted">{t('conflict.otherToTrash')}</span>
          </div>
        </div>
      </Card>
    </li>
  )
}

/** What one side's version is: where the side is, how big and how old the file is, and its name now. */
function SideHolds({
  label,
  place,
  version,
  newer,
  differs,
}: {
  label: string
  place?: string
  version: SideVersion
  newer: boolean
  /** Which values the other side has otherwise, so the eye finds the difference first. */
  differs: { size: boolean; mod: boolean }
}) {
  const { t, locale } = useT()
  const modified = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short' }).format(new Date(version.mod))
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <span className="glim-eyebrow">{label}</span>
        <div className="flex flex-wrap items-center gap-2">
          {place && (
            <span dir="ltr" className="text-start text-body font-semibold text-stone-text [overflow-wrap:anywhere]">
              {place}
            </span>
          )}
          {newer && <Badge tone="ok">{t('conflict.newer')}</Badge>}
        </div>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-subline">
        <dt className="text-stone-textSub">{t('conflict.size')}</dt>
        <dd className="text-stone-text">
          <Differs marked={differs.size}>
            <Num>{bytes(version.size)}</Num>
          </Differs>
        </dd>
        <dt className="text-stone-textSub">{t('conflict.changed')}</dt>
        <dd className="text-stone-text">
          <Differs marked={differs.mod}>{modified}</Differs>
        </dd>
        <dt className="text-stone-textSub">{t('conflict.namedNow')}</dt>
        <dd dir="ltr" className="text-start font-mono text-stone-text [overflow-wrap:anywhere]">
          {version.path.split('/').pop()}
        </dd>
      </dl>
    </div>
  )
}

function Differs({ marked, children }: { marked: boolean; children: ReactNode }) {
  if (!marked) return children
  return (
    <mark className="rounded-[4px] bg-[color-mix(in_srgb,var(--color-accent)_24%,transparent)] px-1.5 font-semibold text-stone-text">
      {children}
    </mark>
  )
}
