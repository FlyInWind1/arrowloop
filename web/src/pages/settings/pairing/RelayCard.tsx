import { relayFormOf, relayModeOf, type RelayForm } from '@glimstone/core'
import { RelayCard as GlimRelayCard } from '@glimstone/react/RelayCard'
import { useEffect, useMemo, useRef, useState } from 'react'

import { api, type ConnectInfo, type RelayChange, type RelayConfig } from '../../../lib/api'
import { useT } from '../../../lib/i18n'
import { refusalText } from '../../../lib/pairing'
import { memberRoutes, relayText, relayUsageShown } from '../../../lib/relayText'
import { useToast } from '../../../lib/toast'
import logo from '../../../../public/favicon.svg?raw'

/** How long typing has to pause before the address is saved. */
const SETTLE_MS = 800

/** The logo the route picture draws for both instances. */
export const MARK = `data:image/svg+xml,${encodeURIComponent(logo)}`

/**
 * Which relay carries the group: the project's, one of the owner's own, or
 * this instance serving it. GlimStone's card draws it, and this keeps the
 * setting and saves every control on its own.
 */
export function RelayCard({ group, relay, hueIndex, onRelay, onRefresh }: {
  group: ConnectInfo
  relay: RelayConfig
  hueIndex: number
  onRelay: (r: RelayConfig) => void
  onRefresh: () => Promise<unknown>
}) {
  const { t, lang } = useT()
  const push = useToast()
  // The route just picked, until the engine has stored it.
  const [picked, setPicked] = useState<RelayForm | null>(null)
  const form: RelayForm = picked ?? relayFormOf(relay)
  const save = (change: RelayChange) => api.saveRelay(change).then(onRelay)
  const address = useTyped(relay.relayUrl, (relayUrl) => save({ relayUrl }))
  const proxy = useTyped(relay.relayProxy ?? '', (relayProxy) => save({ relayProxy }))
  const [checking, setChecking] = useState(false)

  const text = useMemo(() => relayText(t, relay.follows, relay.from), [t, relay.follows, relay.from])
  const routes = useMemo(() => memberRoutes(group.members), [group.members])

  // Picking the instance route is what makes this instance serve, at the
  // address the browser reached it at unless it served before, and leaving it
  // stops serving, so no relay runs here that the card does not show.
  function pick(next: RelayForm) {
    const change: RelayChange = {}
    if (relayModeOf(next) !== relay.mode) change.mode = relayModeOf(next)
    if (next === 'instance') {
      change.serve = true
      change.serveUrl = relay.serveUrl || window.location.origin
    } else if (relay.serve) {
      change.serve = false
    }
    setPicked(next)
    if (Object.keys(change).length === 0) return
    api
      .saveRelay(change)
      .then(onRelay)
      .catch((e: unknown) => push(refusalText(t, e), 'fail'))
      .finally(() => setPicked(null))
  }

  function check() {
    setChecking(true)
    void onRefresh().finally(() => setChecking(false))
  }

  return (
    <GlimRelayCard
      text={text}
      app="ArrowLoop"
      mark={MARK}
      lang={lang}
      form={form}
      address={address.value}
      addressError={address.error}
      proxy={proxy.value}
      proxyError={proxy.error}
      connected={relay.connected}
      routes={routes}
      grouped={group.active}
      checking={checking}
      usage={relayUsageShown(relay)}
      canServe={relay.canServe}
      follows={relay.follows}
      onPick={pick}
      onAddress={address.type}
      onProxy={proxy.type}
      onRefresh={check}
      hueIndex={hueIndex}
    />
  )
}

/**
 * A text field that saves once typing pauses. The page reads the relay again
 * whenever the group changes, which must not undo what is being typed.
 */
function useTyped(saved: string, store: (value: string) => Promise<unknown>) {
  const { t } = useT()
  const [value, setValue] = useState(saved)
  const [error, setError] = useState<string | undefined>()
  const typing = useRef(false)
  // Counts keystrokes, so only the save of the last one ends the typing.
  const edits = useRef(0)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!typing.current) setValue(saved)
  }, [saved])
  useEffect(() => () => window.clearTimeout(timer.current), [])

  function type(next: string) {
    const edit = ++edits.current
    typing.current = true
    setValue(next)
    setError(undefined)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      store(next)
        .catch((e: unknown) => setError(refusalText(t, e)))
        .finally(() => {
          if (edit === edits.current) typing.current = false
        })
    }, SETTLE_MS)
  }

  return { value, error, type }
}
