import { ConnectionRow } from '@glimstone/react/ConnectionRow'
import { useState } from 'react'

import { ConfirmWindow } from '../components/ConfirmWindow'
import { Text } from '../components/Field'
import { IconConfirm, IconLink, IconTrash } from '../components/glyphs'
import { api, type HostNames } from '../lib/api'
import { errorText } from '../lib/errorText'
import { Button } from '../lib/glimstone/Button'
import { Card } from '../lib/glimstone/Card'
import { useHosts } from '../lib/hosts'
import { useT } from '../lib/i18n'

const PROBLEM = 'allowed-host-problem'

/** The host names somebody allowed, drawn while one can be refused or is on the list. */
export function HostsCard({ hueIndex }: { hueIndex: number }) {
  const { t } = useT()
  const [names, setNames] = useHosts()
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState('')
  const [removing, setRemoving] = useState<string | null>(null)

  if (!names || (!names.asks && names.allowed.length === 0)) return null

  async function save(change: Promise<HostNames>) {
    try {
      setNames(await change)
      setProblem('')
      return true
    } catch (e) {
      setProblem(errorText(t, e))
      return false
    }
  }

  return (
    <div data-testid="allowed-hosts">
      <Card title={t('hosts.title')} hint={t('hosts.hint')} hueIndex={hueIndex}>
        {names.allowed.length > 0 && (
          <div className="flex flex-col gap-2">
            {names.allowed.map((host) => (
              <ConnectionRow
                key={host}
                name={host}
                mark={<IconLink />}
                text={{ test: '', edit: '', remove: t('edit.remove') }}
                labelKeys={{ remove: 'edit.remove' }}
                onRemove={() => setRemoving(host)}
              />
            ))}
          </div>
        )}
        <form
          className="flex flex-wrap items-center gap-2 [&>input]:min-w-[12rem] [&>input]:flex-1"
          onSubmit={(e) => {
            e.preventDefault()
            void save(api.allowHost(typed.trim())).then((done) => done && setTyped(''))
          }}
        >
          <Text
            value={typed}
            onChange={(next) => {
              setTyped(next)
              setProblem('')
            }}
            label={t('hosts.name')}
            placeholder="files.example.com"
            problem={problem ? PROBLEM : undefined}
          />
          <Button label={t('hosts.allow')} labelKey="hosts.allow" glyph={<IconConfirm />} type="submit" disabled={!typed.trim()} />
        </form>
        {problem && (
          <p id={PROBLEM} role="alert" className="text-subline text-statusFail">
            {problem}
          </p>
        )}
        {removing && (
          <ConfirmWindow
            title={t('hosts.removeTitle', { host: removing })}
            message={t('hosts.removeStakes')}
            confirmLabel={t('edit.remove')}
            confirmLabelKey="edit.remove"
            confirmGlyph={<IconTrash />}
            cancelLabel={t('confirm.cancel')}
            confirmAsk={{ verb: 'remove' }}
            onCancel={() => setRemoving(null)}
            onConfirm={() => {
              setRemoving(null)
              void save(api.dropHost(removing))
            }}
          />
        )}
      </Card>
    </div>
  )
}
