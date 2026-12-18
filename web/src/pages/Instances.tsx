import { OtherInstances, ThisInstance } from '../components/OtherInstances'
import { Empty } from '../components/Shell'
import { useT } from '../lib/i18n'

/**
 * This instance and then the others of the group with their jobs, the page the
 * sidebar leads to once it is pinned and its tile draws under its own card
 * otherwise.
 */
export function Instances({ firstHue = 0 }: { firstHue?: number }) {
  const { t } = useT()
  return (
    <OtherInstances
      firstHue={firstHue}
      lead={<ThisInstance hueIndex={firstHue} />}
      empty={
        // Nothing else is paired, so the picture stands alone, centred in what the page leaves free.
        <div className="flex flex-1 items-center justify-center">
          <Empty art="instances">{t('instances.none')}</Empty>
        </div>
      }
    />
  )
}
