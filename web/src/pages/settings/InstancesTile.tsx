import type { ReactNode } from 'react'

import { ToggleRow } from '../../components/ToggleRow'
import { Button } from '../../lib/glimstone/Button'
import { Card } from '../../lib/glimstone/Card'
import { useT } from '../../lib/i18n'
import { setNavPin, useNavPins } from '../../lib/navPins'
import { navigate } from '../../lib/router'
import { SettingsRow } from './rows'

/**
 * Instances on its tile, as Targets has it: the sidebar switch in one card,
 * and under it the page whole while the page is not in the sidebar, so the
 * other instances' jobs can be run from here. Pinned, the page lives where
 * the sidebar leads and the tile shows the way.
 */
export function InstancesTile({ page }: { page: ReactNode }) {
  const { t } = useT()
  const pinned = useNavPins().instances
  return (
    <>
      <Card title={t('targets.pageCard')} hueIndex={0}>
        <ToggleRow
          label={t('settings.showInSidebar')}
          hint={t('settings.showInSidebarHint')}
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

