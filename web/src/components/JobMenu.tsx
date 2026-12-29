import { useState, type ReactNode } from 'react'

import { JobEditor, RemoveJobDialog, StartOverDialog } from './JobEditor'
import type { MenuEntry } from './Menu'
import { NewestRunSheet } from './RunSheet'
import type { useJobConfig } from '../pages/Editor'
import type { Job } from '../lib/api'
import { useGoTo } from '../lib/goTo'
import { useT } from '../lib/i18n'
import { openJobCard, type JobPageCard } from '../lib/jobCards'
import { jobMenu } from '../lib/jobMenu'

type JobConfig = ReturnType<typeof useJobConfig>

/**
 * Everything a job's row offers besides Run now, for its More menu, and the
 * windows those entries open. Only a job in the configuration file can be
 * paused, edited, copied or removed from here; the preview, the check and the
 * duplicate search are cards on the job's page and open it at theirs.
 */
export function useJobMenu(config: JobConfig): {
  more: (job: Job) => MenuEntry[]
  edit: (at: number, added: boolean) => void
  editing: number | null
  windows: ReactNode
} {
  const { t } = useT()
  const goTo = useGoTo()
  const [editing, setEditing] = useState<{ at: number; added: boolean } | null>(null)
  const [removing, setRemoving] = useState<number | null>(null)
  const [startingOver, setStartingOver] = useState<string | null>(null)
  const [logOf, setLogOf] = useState<string | null>(null)

  function more(job: Job): MenuEntry[] {
    const at = config.jobs?.findIndex((raw) => raw.name === job.name) ?? -1
    const card = (which: JobPageCard) => () => openJobCard(job.name, which)
    const saved = at !== -1
    return [
      ...(saved
        ? [
            {
              label: job.disabled ? t('jobs.resume') : t('jobs.pause'),
              labelKey: job.disabled ? ('jobs.resume' as const) : ('jobs.pause' as const),
              tip: job.disabled && job.running ? t('jobs.resumeRunningHint') : undefined,
              disabled: config.busy,
              onSelect: () => void config.setDisabled(job.name, !job.disabled),
            },
          ]
        : []),
      ...jobMenu(t, {
        edit: saved ? () => setEditing({ at, added: false }) : undefined,
        duplicate: saved ? () => setEditing({ at: config.duplicate(at), added: true }) : undefined,
        log: job.running || job.recent.length > 0 ? () => setLogOf(job.name) : undefined,
        preview: card('preview'),
        check: card('check'),
        dupes: card('dupes'),
        trash: () => goTo({ tab: 'trash', job: job.name }),
        startOver: job.running ? undefined : () => setStartingOver(job.name),
        remove: saved ? () => setRemoving(at) : undefined,
      }),
    ]
  }

  const windows = (
    <>
      {editing && config.jobs?.[editing.at] && (
        <JobEditor config={config} at={editing.at} added={editing.added} onClose={() => setEditing(null)} />
      )}
      {removing !== null && <RemoveJobDialog config={config} at={removing} onClose={() => setRemoving(null)} />}
      {startingOver !== null && <StartOverDialog job={startingOver} onClose={() => setStartingOver(null)} />}
      {logOf !== null && <NewestRunSheet job={logOf} onClose={() => setLogOf(null)} />}
    </>
  )

  return { more, edit: (at, added) => setEditing({ at, added }), editing: editing?.at ?? null, windows }
}
