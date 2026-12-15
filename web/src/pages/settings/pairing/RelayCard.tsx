import { relayFormOf, relayModeOf, type RelayForm } from '@glimstone/core'
import { RelayCard as GlimRelayCard } from '@glimstone/react/RelayCard'
import { useEffect, useMemo, useRef, useState } from 'react'

import { api, type ConnectInfo, type RelayChange, type RelayConfig } from '../../../lib/api'
import { useT } from '../../../lib/i18n'
import { refusalText } from '../../../lib/pairing'
import { relayText, relayUsageShown } from '../../../lib/relayText'
import { useToast } from '../../../lib/toast'
import logo from '../../../../public/favicon.svg?raw'

/** How long typing has to pause before the address is saved. */
const SETTLE_MS = 800

/** The logo the route picture draws for both instances. */
const MARK = `data:image/svg+xml,${encodeURIComponent(logo)}`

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
  const [address, setAddress] = useState(relay.relayUrl)
  const [addressError, setAddressError] = useState<string | undefined>()
  const [checking, setChecking] = useState(false)
  const typing = useRef(false)
  // Counts keystrokes, so only the save of the last one ends the typing.
  const edits = useRef(0)
  const timer = useRef<number | undefined>(undefined)

  // The page reads the relay again whenever the group changes, which must not undo what is being typed.
  useEffect(() => {
    if (!typing.current) setAddress(relay.relayUrl)
  }, [relay.relayUrl])
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const text = useMemo(() => relayText(t, relay.follows), [t, relay.follows])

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

  function type(next: string) {
    const edit = ++edits.current
    typing.current = true
    setAddress(next)
    setAddressError(undefined)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      api
        .saveRelay({ relayUrl: next })
        .then(onRelay)
        .catch((e: unknown) => setAddressError(refusalText(t, e)))
        .finally(() => {
          if (edit === edits.current) typing.current = false
        })
    }, SETTLE_MS)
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
      address={address}
      addressError={addressError}
      connected={relay.connected}
      grouped={group.active}
      checking={checking}
      usage={relayUsageShown(relay)}
      canServe={relay.canServe}
      onPick={pick}
      onAddress={type}
      onRefresh={check}
      hueIndex={hueIndex}
    />
  )
}
