import { useEffect, useState } from 'react'

import { Badge } from '../lib/glimstone/Badge'
import { InfoBubble } from '../lib/glimstone/InfoBubble'
import { api, type RunEntry } from '../lib/api'
import { entryLabel, entryNote, runLine, transferLabel, unreadFolder } from '../lib/entryLabel'
import { useGoTo } from '../lib/goTo'
import { arrived, inTransfer, type Moving } from '../lib/inTransfer'
import { usePlaces } from '../lib/places'
import { acrossDays, lineClock } from '../lib/runLog'
import { useSpelling, useT } from '../lib/i18n'
import { Button } from '../lib/glimstone/Button'
import { IconConflict } from './glyphs'

/**
 * What one run did, path by path, fetched when the run is opened.
 *
 * A scheduled run resolves every conflict by keeping both versions, since it
 * cannot choose for anybody; the run points to the conflicts tab, where that
 * choice is made.
 */

/** The note a run writes on a conflict it kept both versions of; see plan.Resolution. */
const KEPT_BOTH = 'keep both'

/**
 * Which lines are a problem, so a failed run's own lines stand out in it. A
 * folder that could not be read is a warning: nothing in it was touched. A
 * connection that was lost is a warning until the line that says it is back,
 * and the check after a run is one when the sides still differ. So is a file
 * written to while it was copied, which waits for the next run.
 */
function tone(e: RunEntry): 'ok' | 'warn' | 'fail' | 'neutral' {
  if (unreadFolder(e)) return 'warn'
  if (e.Kind === 'conflict' || e.Kind === 'changing') return 'warn'
  if (e.Kind === 'connection') return e.Code === 'connectionBack' ? 'ok' : 'warn'
  if (e.Code === 'afterCheckWaiting') return 'neutral'
  if (e.Kind === 'check') return e.Code === 'afterCheckSame' || e.Code === 'afterCheckCarried' ? 'ok' : 'warn'
  return 'neutral'
}

export function RunDetail({
  run,
  job,
  started,
  tick = 0,
  running = false,
  moving = [],
  onEntries,
}: {
  run: number
  job: string
  /** When the run started, which tells whether its lines need their dates. */
  started: string
  /** Changes while the run is still going, to read its lines again. */
  tick?: number
  /** Whether the run is still going, and may yet find something to do. */
  running?: boolean
  /** The files the run has in transfer, while it goes. */
  moving?: Moving[]
  /** Hears the lines once they are read, for a window that offers to save them. */
  onEntries?: (entries: RunEntry[]) => void
}) {
  const { t, lang, locale } = useT()
  const spell = useSpelling()
  const goTo = useGoTo()
  const { jobs, drives } = usePlaces()
  const config = jobs.find((j) => j.name === job)
  const [entries, setEntries] = useState<RunEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Emptied only for another run: a running run's lines are read again every
  // second and stay on screen meanwhile.
  useEffect(() => {
    setEntries(null)
    setError(null)
  }, [run])

  useEffect(() => {
    let live = true
    api
      .runEntries(run)
      .then((got) => {
        if (!live) return
        setEntries(got)
        onEntries?.(got)
      })
      .catch((e: Error) => {
        if (live) setError(e.message)
      })
    return () => {
      live = false
    }
  }, [run, tick])

  if (error) return <p className="py-2 text-subline text-statusFail">{error}</p>
  if (entries === null) return <p className="py-2 text-subline text-stone-textMuted">{t('history.loading')}</p>
  const nothing = <p className="py-2 text-subline text-stone-textMuted">{t('history.nothing')}</p>
  const flying = inTransfer(moving, entries)
  if (entries.length === 0 && flying.length === 0) return nothing

  const keptBoth = entries.filter((e) => e.Kind === 'conflict' && e.Note === KEPT_BOTH).length
  // A run from an older engine has no times, and its lines keep the three columns.
  const timed = entries.some((e) => e.At)
  const clock = lineClock(acrossDays(started, entries.map((e) => e.At)))

  return (
    <div className="glim-content-fade flex flex-col gap-2 pb-3">
      {/* The path takes what it needs up to 40 per cent and the note the rest,
          so in a wide window the notes start right after the paths and line up.
          On a phone three columns leave the note a sliver, so the badge stands
          above the path and the note instead. Every other line is shaded, so
          a line with nothing in the middle can still be followed across. */}
      <ul
        className={`al-run-log flex flex-col sm:grid sm:gap-x-3 ${timed ? 'sm:grid-cols-[auto_auto_fit-content(40%)_minmax(0,1fr)]' : 'sm:grid-cols-[auto_fit-content(40%)_minmax(0,1fr)]'}`}
      >
        {/* What is in transfer stands first, where it is seen without scrolling past what is done. */}
        {flying.map((m) => (
          <li
            key={`moving-${m.path}`}
            className={`flex flex-col items-start rounded-control px-2 py-1.5 text-subline even:bg-stone-surface2/60 max-sm:gap-1 sm:grid sm:grid-cols-subgrid ${timed ? 'sm:col-span-4' : 'sm:col-span-3'}`}
          >
            <span className="flex items-center gap-2 sm:contents">
              {timed && <span />}
              <Badge tone="active" className="justify-self-start">
                {transferLabel(t, m.side, config, drives)}
              </Badge>
            </span>
            <span className="min-w-0 break-all font-mono text-stone-text" title={m.path}>
              {m.path}
            </span>
            <span className="glim-num min-w-0 text-stone-textMuted">{arrived(m, lang)}</span>
          </li>
        ))}
        {entries.map((e, i) => {
          const note = entryNote(t, e, spell)
          return (
            <li
              key={`${e.Path}-${i}`}
              className={`flex flex-col items-start rounded-control px-2 py-1.5 text-subline even:bg-stone-surface2/60 max-sm:gap-1 sm:grid sm:grid-cols-subgrid ${timed ? 'sm:col-span-4' : 'sm:col-span-3'}`}
            >
              {/* On a phone the time sits beside the badge, and in columns each takes its own. */}
              <span className="flex items-center gap-2 sm:contents">
                {timed && (
                  <time dateTime={e.At} className="glim-num whitespace-nowrap text-meta text-stone-textMuted">
                    {e.At && new Date(e.At).toLocaleString(locale, clock)}
                  </time>
                )}
                <Badge tone={tone(e)} className="justify-self-start">
                  {entryLabel(t, e, config, drives)}
                </Badge>
              </span>
              {/* An empty path holds the middle column in the grid but would
                  leave a gap in the stack. */}
              <span className="min-w-0 break-all font-mono text-stone-text empty:max-sm:hidden" title={e.Path}>
                {e.Path}
              </span>
              {note && (
                <span className="min-w-0 text-stone-textMuted" title={note}>
                  {note}
                </span>
              )}
            </li>
          )
        })}
      </ul>
      {!running && entries.every(runLine) && nothing}

      {/* Deciding happens in the conflicts tab, which knows which of these are
          still open; this run's record stays as it was. */}
      {keptBoth > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="flex items-center gap-1.5 text-subline text-stone-textMuted">
            {t('history.keptBoth', { count: keptBoth })}
            <InfoBubble tip={t('history.keptBothHint')} />
          </span>
          <Button
            label={t('history.toConflicts')}
            labelKey="history.toConflicts"
            glyph={<IconConflict />}
            onClick={() => goTo({ tab: 'conflicts', job })}
          />
        </div>
      )}
    </div>
  )
}
