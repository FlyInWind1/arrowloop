import { useEffect, useState } from 'react'

import { Dialog } from './Dialog'
import { IconClose, IconSave, IconTrash } from './glyphs'
import { ToggleRow } from './ToggleRow'
import { Button } from '../lib/glimstone/Button'
import { ConfirmWindow } from './ConfirmWindow'
import { PairedFilesNotice } from './PairingNotice'
import type { RawJob } from '../lib/api'
import { useHost } from '../lib/host'
import { uniqueName } from '../lib/jobCopy.data'
import { folderName } from '../lib/jobName'
import { useT } from '../lib/i18n'
import { sideClash } from '../lib/sideClash'
import { useToast } from '../lib/toast'
import { JobForm, JobSides, useJobConfig } from '../pages/Editor'

export type JobConfig = ReturnType<typeof useJobConfig>

/**
 * What the window needs of a job list: this instance's whole list, or the one
 * job of another instance that is open here. Only a job added for the window
 * is ever removed by it.
 */
export type EditedJobs = Pick<JobConfig, 'jobs' | 'known' | 'remotes' | 'busy' | 'patch' | 'replace' | 'save'> & {
  remove?: JobConfig['remove']
  /** The groups the job can join. Another instance's job window offers none. */
  groups?: JobConfig['groups']
  addGroup?: JobConfig['addGroup']
}

/**
 * A job's settings in a window, its two sides standing above the card that
 * holds the rest, with Save as its main button. Cancel puts the entry back as
 * it was, and drops a job that was only just added.
 *
 * A new job takes its name from the folder chosen for it, until somebody types
 * a name of their own.
 */
export function JobEditor({
  config,
  at,
  added,
  onClose,
  onSaved,
}: {
  config: EditedJobs
  /** The entry's place in the configuration. */
  at: number
  /** A job made for this window, which Cancel takes away again. */
  added: boolean
  onClose: () => void
  /** Told the name the job was saved under, which a rename changes. */
  onSaved?: (name: string) => void
}) {
  const { t } = useT()
  const host = useHost()
  const [original] = useState<RawJob | undefined>(() => config.jobs?.[at])
  // Counts refused saves, so each one remounts the button and shakes it again.
  const [refused, setRefused] = useState(0)
  const [named, setNamed] = useState(!added)
  // A new job says a clash of its sides once its Save was refused, since its
  // sides are still being typed. A saved job says so at once.
  const [tried, setTried] = useState(!added)
  const job = config.jobs?.[at]

  function patch(next: Partial<RawJob>) {
    if ('name' in next) setNamed(true)
    else if (!named && job && ('left' in next || 'right' in next)) {
      const sides = { ...job, ...next }
      const folder = folderName(sides.left ?? '') || folderName(sides.right ?? '')
      if (folder) {
        const others = (config.jobs ?? []).filter((_, i) => i !== at).map((j) => j.name ?? '')
        const name = uniqueName(folder, others)
        // The state database was named after the placeholder, so it follows.
        const state = job.state === `state/${job.name}.db` ? { state: `state/${name}.db` } : {}
        next = { ...next, name, ...state }
      }
    }
    config.patch(at, next)
  }

  function cancel() {
    if (added) void config.remove?.(at, false)
    else if (original) config.replace(at, original)
    onClose()
  }

  if (!job) return null
  // The engine refuses these too, but in English.
  const clash = sideClash(job)
  const problem = clash && tried ? { side: clash.spot, text: t(clash.key, clash.vars) } : undefined
  return (
    <Dialog
      title={
        added
          ? t('job.new')
          : host.name
            ? t('job.editTitleOn', { job: original?.name || t('edit.unnamed'), name: host.name })
            : t('job.editTitle', { name: original?.name || t('edit.unnamed') })
      }
      onClose={cancel}
      closeOnBackdrop={false}
      width="widest"
      hero={<JobSides job={job} known={config.known} remotes={config.remotes} patch={patch} problem={problem} />}
      footer={
        <>
          <Button label={t('confirm.cancel')} labelKey="confirm.cancel" glyph={<IconClose />} onClick={cancel} />
          <Button
            key={refused}
            label={config.busy ? t('edit.checking') : t('edit.save')}
            labelKey={config.busy ? 'edit.checking' : 'edit.save'}
            glyph={<IconSave />}
            tone="accent"
            busy={config.busy}
            disabled={config.busy}
            className={refused > 0 ? 'glim-shake' : ''}
            onClick={() => {
              if (clash) {
                setTried(true)
                setRefused((n) => n + 1)
                return
              }
              const name = job.name ?? ''
              void config.save().then((ok) => {
                if (!ok) {
                  setRefused((n) => n + 1)
                  return
                }
                onClose()
                onSaved?.(name)
              })
            }}
          />
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <PairedFilesNotice />
        <JobForm
          job={job}
          others={(config.jobs ?? []).filter((_, i) => i !== at)}
          groups={config.groups}
          onAddGroup={config.addGroup}
          remotes={config.remotes}
          added={added}
          patch={patch}
        />
      </div>
    </Dialog>
  )
}

/**
 * Asks before a job leaves the configuration. Its state database goes with it
 * unless the switch keeps it, which is for a pair that is coming back, so its
 * files do not all count as new.
 */
export function RemoveJobDialog({
  config,
  at,
  onClose,
  onRemoved,
}: {
  config: JobConfig
  at: number
  onClose: () => void
  onRemoved?: () => void
}) {
  const { t } = useT()
  const [dropState, setDropState] = useState(true)
  const name = config.jobs?.[at]?.name
  if (!name) return null
  return (
    <ConfirmWindow
      title={t('edit.removeJob')}
      message={t('edit.removeStakes', { name })}
      confirmLabel={t('confirm.delete')}
      confirmGlyph={<IconTrash />}
      cancelLabel={t('confirm.cancel')}
      confirmAsk={{ verb: 'delete' }}
      extra={
        <ToggleRow
          label={t('edit.removeState')}
          hint={t('edit.removeStateHint')}
          checked={dropState}
          onChange={setDropState}
          hueIndex={0}
        />
      }
      onCancel={onClose}
      onConfirm={() => {
        onClose()
        void config.remove(at, dropState, name, onRemoved)
      }}
    />
  )
}

/** Reports what the configuration refused as a toast, the one place failures are told. */
export function useConfigErrors(config: { error: string | null }) {
  const push = useToast()
  useEffect(() => {
    if (config.error) push(config.error, 'fail')
  }, [config.error, push])
}
