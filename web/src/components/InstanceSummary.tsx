import { StatusSummary } from '@glimstone/react/StatusSummary'

import { instanceNote, useOtherInstances } from './OtherInstances'
import { Button } from '../lib/glimstone/Button'
import { Card } from '../lib/glimstone/Card'
import { useT } from '../lib/i18n'
import { sumInstances } from '../lib/instanceSum'
import { kindName } from '../lib/pairing'
import { navigate } from '../lib/router'

/**
 * The instances paired with this one in one line, naming only those that are
 * not connected and why. Their cards stand on the Instances page, where the
 * button leads.
 */
export function InstanceSummary({ hueIndex }: { hueIndex: number }) {
  const { t, lang } = useT()
  const [instances] = useOtherInstances()
  if (instances.length === 0) return null
  const { connected, others, tone } = sumInstances(instances)
  return (
    <Card title={t('instances.title')} hueIndex={hueIndex}>
      <div className="flex flex-col gap-4">
        <StatusSummary tone={tone} title={t('instances.connected', { count: connected, total: instances.length })} />
        {others.length > 0 && (
          <ul className="flex flex-col gap-3">
            {others.map((other) => (
              <li key={other.id} className="flex flex-col">
                <span className="truncate text-body">{other.name || kindName(t, other.deployment)}</span>
                <span className="text-subline text-stone-textSub">{instanceNote(other, t, lang)}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end">
          <Button label={t('instances.showAll')} labelKey="instances.showAll" onClick={() => navigate('/instances')} />
        </div>
      </div>
    </Card>
  )
}
