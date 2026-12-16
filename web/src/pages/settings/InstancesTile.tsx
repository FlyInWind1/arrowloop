import { useEffect, useState, type ReactNode } from 'react'

import { ToggleRow } from '../../components/ToggleRow'
import { api } from '../../lib/api'
import { Button } from '../../lib/glimstone/Button'
import { Card } from '../../lib/glimstone/Card'
import { useT } from '../../lib/i18n'
import { setNavPin, useNavPins } from '../../lib/navPins'
import { navigate } from '../../lib/router'
import { pairedDevices } from '../../lib/shares'
import { SettingsRow } from './rows'

/**
 * Instances on its tile, as Targets has it: the sidebar switch and how many
 * instances are paired in one card, and under it the page whole while the page
 * is not in the sidebar, so the other instances' jobs can be run from here.
 * Pinned, the page lives where the sidebar leads and the tile shows the way.
 */
export function InstancesTile({ page }: { page: ReactNode }) {
  const { t } = useT()
  const pinned = useNavPins().instances
  const count = usePairedCount()
  return (
    <>
      <Card title={t('targets.pageCard')} hueIndex={0}>
        <ToggleRow
          label={t('settings.showInSidebar')}
          hint={t('settings.showInSidebarHint')}
          checked={pinned}
          onChange={(on) => setNavPin('instances', on)}
        />
        <SettingsRow label={t('instances.title')}>
          <span className="flex items-center gap-3">
            <span className="glim-num text-body text-stone-textSub">{count ?? ''}</span>
            {pinned && <Button label={t('settings.open')} labelKey="settings.open" onClick={() => navigate('/instances')} />}
          </span>
        </SettingsRow>
      </Card>
      {!pinned && page}
    </>
  )
}

/** The approved instances, here or away, read once; a failed read leaves the number out. */
function usePairedCount(): number | null {
  const [count, setCount] = useState<number | null>(null)
  useEffect(() => {
    api
      .connect()
      .then((group) => setCount(pairedDevices(group).length))
      .catch(() => {})
  }, [])
  return count
}
