import { OtherInstances, ThisInstance } from '../components/OtherInstances'
import { Empty } from '../components/Shell'
import { Card } from '../lib/glimstone/Card'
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
        <Card title={t('instances.title')} hueIndex={firstHue + 1}>
          <Empty art="instances">{t('instances.none')}</Empty>
        </Card>
      }
    />
  )
}
