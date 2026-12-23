import { componentText } from '@glimstone/core'
import { Notice } from '@glimstone/react/Notice'

import { api, type HostNames } from '../lib/api'
import { errorText } from '../lib/errorText'
import { Button } from '../lib/glimstone/Button'
import { useHosts } from '../lib/hosts'
import { useT } from '../lib/i18n'
import { useToast } from '../lib/toast'
import { IconConfirm } from './glyphs'

/** The host names somebody tried to open this instance under, each waiting to be allowed or dismissed. */
export function HostNotices() {
  const { t, lang } = useT()
  const push = useToast()
  const [names, setNames] = useHosts()

  function answer(asked: Promise<HostNames>, done?: string) {
    asked.then(
      (next) => {
        setNames(next)
        if (done) push(done)
      },
      (e) => push(errorText(t, e), 'fail'),
    )
  }

  return names?.waiting.map((host) => (
    <Notice
      key={host}
      tone="warn"
      text={componentText(lang).notice}
      onDismiss={() => answer(api.dismissHost(host))}
      action={
        <Button
          label={t('hosts.allow')}
          labelKey="hosts.allow"
          glyph={<IconConfirm />}
          onClick={() => answer(api.allowHost(host), t('hosts.allowed', { host }))}
        />
      }
    >
      {t('hosts.notice', { host })}
    </Notice>
  ))
}
