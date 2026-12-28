import { copyText } from '@glimstone/core'
import { useEffect, useState } from 'react'

import { Dialog } from './Dialog'
import { FailureText } from './FailureText'
import { IconCheck, IconClose, IconCopy, IconExport } from './glyphs'
import { RunDetail } from './RunDetail'
import { api, type Run, type RunEntry } from '../lib/api'
import { bytes } from '../lib/bytes'
import { dayTime } from '../lib/dayTime'
import { download } from '../lib/download'
import { entryLabel, entryNote } from '../lib/entryLabel'
import { Button } from '../lib/glimstone/Button'
import { useSpelling, useT } from '../lib/i18n'
import { own } from '../lib/own'
import { useLive } from '../lib/live'
import { useLiveTick } from '../lib/liveTick'
import { usePlaces } from '../lib/places'
import { runLength } from '../lib/runLength'
import { runLog, runLogName, stoppedText } from '../lib/runLog'
import { sameRun } from '../lib/sameRun'

/** How many of a job's newest runs are read to find the open one again, past a run that started since. */
const FOLLOWED = 5

/**
 * A job's newest run in its window: the one going while the job runs, else
 * the last one. The window stays on that run, reads it again while it goes
 * and takes up its stored record once it ends.
 */
export function NewestRunSheet({ job, onClose }: { job: string; onClose: () => void }) {
  const [run, setRun] = useState<Run | null>(null)
  const tick = useLiveTick(!!run?.Running)

  useEffect(() => {
    let live = true
    api.history(job, 'all', FOLLOWED, '', '', true).then(
      (got) => {
        if (!live) return
        if (tick === 0) {
          if (got[0]) setRun(got[0])
          else onClose()
          return
        }
        // A run that ends without a record, such as one a safety brake held, stays as it was last read.
        setRun((was) => was && (sameRun(got, was) ?? { ...was, Running: false }))
      },
      () => live && tick === 0 && onClose(),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job, tick])

  return run && <RunSheet run={run} onClose={onClose} />
}

/**
 * One run in a window: when, how long, what it added up to, why it failed if
 * it did, and every path it touched. A running run is read again while it
 * goes. Every run's window shares one size, the last one dragged to.
 */
export function RunSheet({ run, onClose }: { run: Run; onClose: () => void }) {
  const { t, lang, locale } = useT()
  const spell = useSpelling()
  const { jobs, drives } = usePlaces()
  const { moving } = useLive()
  const tick = useLiveTick(!!run.Running)
  // Null until the lines are read, so nothing is copied that claims the run did nothing.
  const [entries, setEntries] = useState<RunEntry[] | null>(null)
  const [copied, setCopied] = useState(false)
  const when = dayTime(run.Started, locale, (p) => t('list.when', p))
  const figures: [string, string | number][] = [
    [t('history.fig.copied'), run.Copied],
    [t('history.fig.moved'), run.Moved],
    [t(run.NoTrash ? 'history.fig.deleted' : 'history.fig.trashed'), run.Trashed],
    [t('history.fig.conflicts'), run.Conflicts],
    [t('history.fig.left'), run.Skipped],
    [t('history.fig.bytes'), bytes(run.Bytes ?? 0, lang)],
  ]
  const length = runLength(run, t, lang, Date.now())
  if (length) figures.unshift([t('overview.duration'), length])
  // Worded as the window words them, so what is sent on reads like what was on screen.
  const config = jobs.find((j) => j.name === run.Job)
  const log = () =>
    runLog(run, entries ?? [], t, lang, (e) => ({
      what: entryLabel(t, e, config, drives),
      note: entryNote(t, e, spell) ?? '',
    }))
  return (
    <Dialog
      title={`${run.Job}, ${when}`}
      onClose={onClose}
      width="wide"
      sizeKey="run"
      footer={
        <>
          <Button label={t('common.close')} labelKey="common.close" glyph={<IconClose />} onClick={onClose} />
          <Button
            label={copied ? t('common.copied') : t('common.copy')}
            labelKey={copied ? 'common.copied' : 'common.copy'}
            glyph={copied ? <IconCheck /> : <IconCopy />}
            disabled={!entries}
            onClick={() => {
              void copyText(log()).then((done) => {
                if (!done) return
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              })
            }}
          />
          <Button
            label={t('history.download')}
            labelKey="history.download"
            glyph={<IconExport />}
            disabled={!entries}
            onClick={() => download(runLogName(run), log())}
          />
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-subline">
          {figures.map(([term, value]) => (
            <div key={term} className="flex items-baseline gap-1.5">
              <dt className="text-stone-textSub">{term}</dt>
              <dd className="glim-num font-medium text-stone-text">{value}</dd>
            </div>
          ))}
        </dl>
        {run.Err && <FailureText raw={run.Err} failure={run.Failure} className="text-statusFail" />}
        {run.Stopped && <p className="text-subline text-stone-textSub">{stoppedText(run, t)}</p>}
        <RunDetail
          run={run.ID}
          job={run.Job}
          started={run.Started}
          tick={run.Running ? tick : 0}
          running={!!run.Running}
          moving={run.Running ? own(moving, run.Job) : undefined}
          onEntries={setEntries}
        />
      </div>
    </Dialog>
  )
}
