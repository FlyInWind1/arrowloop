import { componentText } from '@glimstone/core'
import { ConflictSides, type ConflictSidesText, type ConflictVersion } from '@glimstone/react/ConflictSides'
import { useRef, useState } from 'react'

import { CompareWindow } from '../components/CompareWindow'
import { JobChip } from '../components/JobChip'
import { FilterChoice, ListHead, ListSearch, Narrowed, type Head, type ListSort } from '../components/ListHead'
import { Menu } from '../components/Menu'
import { PageActions } from '../components/PageActions'
import { Tiles } from '../components/Tiles'
import { IconConflict, IconPreview } from '../components/glyphs'
import { Empty, Stack } from '../components/Shell'
import { Since } from '../components/Since'
import { Button } from '../lib/glimstone/Button'
import { Card } from '../lib/glimstone/Card'
import { ConfirmWindow } from '../components/ConfirmWindow'
import { ApiError, api, type ConflictListing, type Job, type OpenConflict, type Resolution, type SideVersion } from '../lib/api'
import { CONFLICT_KINDS, conflictKey, conflictKind, decisionsByJob, otherVersionText, type ConflictKind } from '../lib/conflicts'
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
 * version that loses goes to the trash, so a wrong click is undone from there,
 * unless the job keeps none.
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

  // The jobs where the answer waiting to be confirmed deletes versions for good.
  const bare = new Set(
    asking && asking.keep !== 'both' ? shown.map((c) => c.job).filter((name) => live.jobs.find((j) => j.name === name)?.noTrash) : [],
  )
  const someKept = shown.some((c) => !bare.has(c.job))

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
          message={
            t('conflicts.allConfirm', { count: shown.length }) +
            ' ' +
            (someKept ? t('conflicts.chooseHint') : otherVersionText(t, true)) +
            (someKept && bare.size > 0 ? ` ${[...bare].join(', ')}: ${t('edit.part.forGood')}` : '')
          }
          confirmLabel={t(asking.all)}
          confirmLabelKey={asking.all}
          confirmAsk={{ verb: 'overwrite' }}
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
 * under the two. Compare opens both versions in a window that answers the
 * same way.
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
  const { t, locale, lang } = useT()
  const { drives } = usePlaces()
  const [comparing, setComparing] = useState(false)
  const [sure, setSure] = useState<'left' | 'right' | null>(null)
  // Without a trash the other version is gone for good.
  const keep = (choice: Resolution) => (job?.noTrash && choice !== 'both' ? setSure(choice) : onDecide(choice))
  const places = { left: job && sideName(job.left, drives), right: job && sideName(job.right, drives) }
  const text: ConflictSidesText = {
    left: t('edit.left'),
    right: t('edit.right'),
    newer: t('conflict.newer'),
    size: t('conflict.size'),
    // The engine always reports both sizes, so GlimStone's own words do for the case that never shows.
    sizeUnknown: componentText(lang).conflictSides.sizeUnknown,
    changed: t('conflict.changed'),
    namedNow: t('conflict.namedNow'),
    keep: t('conflict.keepThis'),
    keepSide: t('conflict.keepSide', { side: '{side}' }),
    keepBoth: t('conflict.answerBoth'),
    otherToTrash: otherVersionText(t, job?.noTrash),
  }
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
              <span data-new="conflict-compare" className="flex">
                <Button label={t('compare.open')} labelKey="compare.open" glyph={<IconPreview />} onClick={() => setComparing(true)} />
              </span>
            </div>
            <p className="text-body text-stone-textSub">{t(WHY[c.why ?? ''] ?? 'conflict.why.unknown')}</p>
          </div>

          <ConflictSides
            left={{ ...version(c.left), place: places.left }}
            right={{ ...version(c.right), place: places.right }}
            onKeep={keep}
            busy={busy}
            disabled={!idle}
            text={text}
            lang={locale}
            labelKeys={{ ...KEEP_SIDE, both: 'conflict.answerBoth' }}
          />
        </div>
      </Card>
      {comparing && (
        <CompareWindow
          conflict={c}
          places={places}
          hueIndex={hue}
          busy={busy}
          onKeep={(choice) => {
            setComparing(false)
            keep(choice)
          }}
          onClose={() => setComparing(false)}
        />
      )}
      {sure && (
        <ConfirmWindow
          title={t('conflict.keepSide', { side: places[sure] ?? text[sure] })}
          message={otherVersionText(t, true)}
          confirmLabel={t('conflict.keepSide', { side: places[sure] ?? text[sure] })}
          confirmLabelKey={KEEP_SIDE[sure]}
          confirmAsk={{ verb: 'overwrite' }}
          cancelLabel={t('confirm.cancel')}
          onCancel={() => setSure(null)}
          onConfirm={() => {
            setSure(null)
            onDecide(sure)
          }}
        />
      )}
    </li>
  )
}

function version(v: SideVersion): ConflictVersion {
  return { size: v.size, modified: new Date(v.mod), name: v.path.split('/').pop() ?? v.path }
}
