import type { ReactNode } from 'react'

import { ToggleRow } from '../../components/ToggleRow'
import { Button } from '../../lib/glimstone/Button'
import { Card } from '../../lib/glimstone/Card'
import { useT } from '../../lib/i18n'
import { useNarrow } from '../../lib/narrow'
import { setNavPin, useNavPins } from '../../lib/navPins'
import { navigate } from '../../lib/router'
import { SettingsRow } from './rows'

/**
 * The sidebar switch for the Instances page, with the page under it until it is
 * pinned. A narrow window has no sidebar, so it shows the page alone.
 */
export function InstancesTile({ page }: { page: ReactNode }) {
  const { t } = useT()
  const pinned = useNavPins().instances
  if (useNarrow()) return page
  return (
    <>
      <Card title={t('targets.pageCard')} hueIndex={0}>
        <ToggleRow
          label={t('settings.showInSidebar')}
          checked={pinned}
          onChange={(on) => setNavPin('instances', on)}
        />
        {pinned && (
          <SettingsRow label={t('instances.title')}>
            <Button label={t('settings.open')} labelKey="settings.open" onClick={() => navigate('/instances')} />
          </SettingsRow>
        )}
      </Card>
      {!pinned && page}
    </>
  )
}

