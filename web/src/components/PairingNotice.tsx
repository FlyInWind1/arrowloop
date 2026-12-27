import { componentText } from '@glimstone/core'
import { Notice } from '@glimstone/react/Notice'
import { useDismissed } from '@glimstone/react/useDismissed'
import { useEffect, useState } from 'react'

import { api } from '../lib/api'
import { followExternal } from '../lib/external'
import { manualPage } from '../lib/handbook'
import { useT } from '../lib/i18n'
import { hasPartners } from '../lib/pairing'

const ID = 'paired-files'

/**
 * Points a paired instance in the job editor to the paired device target, since
 * people who just paired two devices look for the other one among the sides.
 */
export function PairedFilesNotice() {
  const { t, lang } = useT()
  const [paired, setPaired] = useState(false)
  const [dismissed, setDismissed] = useDismissed(ID)

  useEffect(() => {
    let live = true
    api.connect().then(
      (group) => live && setPaired(hasPartners(group)),
      () => {},
    )
    return () => {
      live = false
    }
  }, [])

  if (!paired || dismissed) return null
  return (
    <Notice
      onDismiss={() => setDismissed(true)}
      text={componentText(lang).notice}
      action={
        <a
          href={manualPage(lang, 'devices/pairing/#share')}
          target="_blank"
          rel="noopener noreferrer"
          onClick={followExternal}
          className="text-accentInk underline hover:no-underline"
        >
          {t('job.pairedFilesHow')}
        </a>
      }
    >
      {t('job.pairedFiles')}
    </Notice>
  )
}
