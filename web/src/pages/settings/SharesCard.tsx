import { useEffect, useState } from 'react'
import { ConnectionRow } from '@glimstone/react/ConnectionRow'

import { ConfirmWindow } from '../../components/ConfirmWindow'
import { Dialog } from '../../components/Dialog'
import { Choice, FieldRow, Text } from '../../components/Field'
import { FolderPicker } from '../../components/FolderPicker'
import { IconAdd, IconFolder, IconTrash } from '../../components/glyphs'
import { Empty } from '../../components/Shell'
import { api, type SharedFolder } from '../../lib/api'
import { errorText } from '../../lib/errorText'
import { Button } from '../../lib/glimstone/Button'
import { Card } from '../../lib/glimstone/Card'
import { useT } from '../../lib/i18n'
import { newShareId, shareName, withoutShare, withShare } from '../../lib/shares'

/**
 * The folders this instance shares with the devices paired with it, each one
 * read only unless the owner allows changes. The other devices reach one
 * through a target of the kind Paired device.
 */
export function SharesCard({ hueIndex }: { hueIndex: number }) {
  const { t } = useT()
  const [shares, setShares] = useState<SharedFolder[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<SharedFolder | null>(null)
  const [removing, setRemoving] = useState<SharedFolder | null>(null)

  useEffect(() => {
    api.settings().then(
      (s) => setShares(s.shares ?? []),
      (e) => setError(errorText(t, e)),
    )
  }, [t])

  /** Saves the whole list, which is how the engine keeps it, and takes back what it stored. */
  async function save(next: SharedFolder[]) {
    const saved = await api.saveSettings({ shares: next })
    setShares(saved.shares ?? [])
    setError(null)
  }

  const add = () =>
    setEditing({ id: newShareId((shares ?? []).map((s) => s.id)), name: '', path: '', write: false })

  return (
    <div data-new="shared-folders">
      <Card title={t('shares.title')} hint={t('shares.hint')} hueIndex={hueIndex}>
        {shares === null ? (
          error && <p className="text-subline text-statusFail">{error}</p>
        ) : (
          <>
            {shares.length === 0 ? (
              <Empty art="shares">{t('shares.none')}</Empty>
            ) : (
              shares.map((share) => (
                <ConnectionRow
                  key={share.id}
                  name={shareName(share)}
                  mark={<IconFolder />}
                  status={share.path}
                  text={{ test: '', edit: t('shares.edit'), remove: t('edit.remove') }}
                  labelKeys={{ edit: 'shares.edit', remove: 'edit.remove' }}
                  onEdit={() => setEditing(share)}
                  onRemove={() => setRemoving(share)}
                >
                  <p className="glim-connection-status">{t(share.write ? 'shares.readWrite' : 'shares.readOnly')}</p>
                </ConnectionRow>
              ))
            )}
            {error && <p className="text-subline text-statusFail">{error}</p>}
            <div className="glim-empty-foot">
              <Button label={t('shares.add')} labelKey="shares.add" glyph={<IconAdd />} onClick={add} />
            </div>
          </>
        )}

        {editing && shares && (
          <ShareForm
            share={editing}
            isNew={!shares.some((s) => s.id === editing.id)}
            hueIndex={hueIndex}
            onSave={async (share) => {
              await save(withShare(shares, share))
              setEditing(null)
            }}
            onClose={() => setEditing(null)}
          />
        )}
        {removing && shares && (
          <ConfirmWindow
            title={t('shares.removeTitle', { name: shareName(removing) })}
            message={t('shares.removeStakes')}
            confirmLabel={t('shares.stop')}
            confirmLabelKey="shares.stop"
            confirmGlyph={<IconTrash />}
            cancelLabel={t('confirm.cancel')}
            onCancel={() => setRemoving(null)}
            onConfirm={() => {
              const gone = removing
              setRemoving(null)
              save(withoutShare(shares, gone.id)).catch((e) => setError(errorText(t, e)))
            }}
          />
        )}
      </Card>
    </div>
  )
}

/** One shared folder's name, place and access, for a new one or one shared already. */
function ShareForm({
  share,
  isNew,
  hueIndex,
  onSave,
  onClose,
}: {
  share: SharedFolder
  isNew: boolean
  hueIndex: number
  onSave: (share: SharedFolder) => Promise<void>
  onClose: () => void
}) {
  const { t } = useT()
  const [name, setName] = useState(share.name ?? '')
  const [path, setPath] = useState(share.path)
  const [write, setWrite] = useState(!!share.write)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState('')

  async function save() {
    setBusy(true)
    setRefused('')
    try {
      await onSave({ ...share, name: name.trim(), path: path.trim(), write })
    } catch (e) {
      setRefused(errorText(t, e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={isNew ? t('shares.add') : shareName(share)}
      width="wide"
      hint={t('shares.hint')}
      hueIndex={hueIndex}
      closeOnBackdrop={false}
      onClose={onClose}
      footer={
        <>
          <Button label={t('confirm.cancel')} labelKey="confirm.cancel" onClick={onClose} />
          <span className="flex-1" />
          <Button
            label={t('edit.save')}
            labelKey="edit.save"
            tone="accent"
            busy={busy}
            disabled={busy || !name.trim() || !path.trim()}
            onClick={() => void save()}
          />
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <FieldRow label={t('edit.name')} hint={t('shares.nameHint')}>
          <Text value={name} onChange={setName} label={t('edit.name')} />
        </FieldRow>
        <FieldRow label={t('shares.folder')} hint={t('shares.folderHint')} width="w-[31rem]">
          <span className="flex w-full flex-wrap items-center gap-2 [&>input]:min-w-[12rem] [&>input]:flex-1">
            <Text value={path} onChange={setPath} label={t('shares.folder')} mono />
            <Button label={t('pick.title')} labelKey="pick.title" glyph={<IconFolder />} onClick={() => setPicking(true)} />
          </span>
          <FolderPicker
            open={picking}
            start={path}
            onClose={() => setPicking(false)}
            onPick={(picked) => {
              setPath(picked)
              setPicking(false)
            }}
          />
        </FieldRow>
        <FieldRow label={t('shares.access')} hint={t('shares.accessHint')}>
          <span className="block w-full">
            <Choice
              value={write ? 'write' : 'read'}
              onChange={(next) => setWrite(next === 'write')}
              label={t('shares.access')}
              options={[
                { value: 'read', label: t('shares.readOnly') },
                { value: 'write', label: t('shares.readWrite') },
              ]}
            />
          </span>
        </FieldRow>
        {refused && (
          <p role="alert" className="text-subline text-statusFail">
            {refused}
          </p>
        )}
      </div>
    </Dialog>
  )
}
