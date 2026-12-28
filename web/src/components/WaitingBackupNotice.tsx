import { componentText } from '@glimstone/core'
import { Notice } from '@glimstone/react/Notice'
import { PasswordField } from '@glimstone/react/PasswordField'
import { useEffect, useState } from 'react'

import { ConfirmWindow } from './ConfirmWindow'
import { FieldRow } from './Field'
import { IconImport } from './glyphs'
import { api, type WaitingBackup } from '../lib/api'
import { errorText } from '../lib/errorText'
import { Button } from '../lib/glimstone/Button'
import { useT } from '../lib/i18n'
import { useToast } from '../lib/toast'

/**
 * A backup another app handed back that this instance cannot open by itself.
 * Its button asks for the password it was made with and puts it back, the
 * cross throws it away here. Read again when somebody comes back to the page,
 * since the restore was started in the other app.
 */
export function WaitingBackupNotice() {
  const { t, lang } = useT()
  const push = useToast()
  const [waiting, setWaiting] = useState<WaitingBackup | null>(null)
  const [asking, setAsking] = useState(false)
  const [password, setPassword] = useState('')
  const [refusal, setRefusal] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    const read = () =>
      void api.waitingBackup().then(
        (next) => live && setWaiting(next),
        () => live && setWaiting(null),
      )
    read()
    window.addEventListener('focus', read)
    return () => {
      live = false
      window.removeEventListener('focus', read)
    }
  }, [])

  function ask(why = '') {
    setPassword('')
    setRefusal(why)
    setAsking(true)
  }

  async function restore() {
    setAsking(false)
    setBusy(true)
    try {
      await api.restoreWaiting(password)
      // Everything the page holds was read from the configuration that changed.
      window.location.reload()
    } catch (e) {
      setBusy(false)
      // Nothing was replaced, so the window comes back for another try.
      ask(errorText(t, e))
    }
  }

  if (!waiting) return null
  return (
    <>
      <Notice
        tone="warn"
        text={componentText(lang).notice}
        onDismiss={() => {
          api.dropWaiting().then(
            () => setWaiting(null),
            (e) => push(errorText(t, e), 'fail'),
          )
        }}
        action={
          <Button label={t('welcome.restore')} labelKey="welcome.restore" glyph={<IconImport />} busy={busy} disabled={busy} onClick={() => ask()} />
        }
      >
        {t('backup.waiting', { app: waiting.app })}
      </Notice>
      {asking && (
        <ConfirmWindow
          title={t('welcome.restore')}
          message={t('backup.waitingConfirm', { app: waiting.app })}
          confirmLabel={t('welcome.restore')}
          confirmLabelKey="welcome.restore"
          confirmAsk={{ verb: 'overwrite' }}
          confirmGlyph={<IconImport />}
          cancelLabel={t('confirm.cancel')}
          extra={
            <FieldRow label={t('backup.password')} hint={t('backup.locked')}>
              <PasswordField
                value={password}
                text={{ show: t('secret.show'), hide: t('secret.hide') }}
                error={refusal || undefined}
                onChange={(e) => {
                  setPassword(e.target.value)
                  setRefusal('')
                }}
              />
            </FieldRow>
          }
          onCancel={() => setAsking(false)}
          onConfirm={() => void restore()}
        />
      )}
    </>
  )
}
