import { OtherInstances, ThisInstance } from '../components/OtherInstances'
import { Empty } from '../components/Shell'
import { useT } from '../lib/i18n'

/**
 * This instance and then the others of the group with their jobs, on its tile
 * in the settings and where the sidebar leads once it is pinned.
 */
export function Instances() {
  const { t } = useT()
  return (
    <OtherInstances
      firstHue={0}
      lead={<ThisInstance hueIndex={0} />}
      empty={
        // Nothing else is paired, so the picture stands alone, centred in what the page leaves free.
        <div className="flex flex-1 items-center justify-center">
          <Empty art="instances">{t('instances.none')}</Empty>
        </div>
      }
    />
  )
}
