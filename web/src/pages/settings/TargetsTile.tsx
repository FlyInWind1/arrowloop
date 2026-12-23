import type { ReactNode } from 'react'

import { ToggleRow } from '../../components/ToggleRow'
import { Button } from '../../lib/glimstone/Button'
import { Card } from '../../lib/glimstone/Card'
import { useT } from '../../lib/i18n'
import { useNarrow } from '../../lib/narrow'
import { setNavPin, useNavPins } from '../../lib/navPins'
import { navigate } from '../../lib/router'
import { SettingsRow } from './rows'
import { SharedFoldersHere, SharesCard } from './SharesCard'

/**
 * The sidebar switch for the Targets page, with the page under it until it is
 * pinned. The folders this instance shares stand among the
 * targets, or in a card of their own once the page is in the sidebar. A narrow
 * window has no sidebar, so it shows the page alone.
 */
export function TargetsTile({ page, shares }: { page: ReactNode; shares: boolean }) {
  const { t } = useT()
  const pinned = useNavPins().targets
  const whole = shares ? <SharedFoldersHere hueIndex={1}>{page}</SharedFoldersHere> : page
  if (useNarrow()) return whole
  return (
    <>
      <Card title={t('targets.pageCard')} hueIndex={0}>
        <ToggleRow
          label={t('settings.showInSidebar')}
          checked={pinned}
          onChange={(on) => setNavPin('targets', on)}
        />
        {pinned && (
          <SettingsRow label={t('nav.targets')}>
            <Button label={t('settings.open')} labelKey="settings.open" onClick={() => navigate('/targets')} />
          </SettingsRow>
        )}
      </Card>
      {shares && pinned && <SharesCard hueIndex={1} />}
      {!pinned && whole}
    </>
  )
}
