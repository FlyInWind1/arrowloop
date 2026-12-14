import { relayFormOf, relayHost, relayModeOf, type RelayCardText, type RelayForm } from '@glimstone/core'
import { relayCardText } from '@glimstone/core/relayCardTexts'
import { RelayCard as GlimRelayCard } from '@glimstone/react/RelayCard'
import { useEffect, useMemo, useRef, useState } from 'react'

import { api, type ConnectInfo, type RelayChange, type RelayConfig } from '../../../lib/api'
import { useT } from '../../../lib/i18n'
import { refusalText, type PairStage } from '../../../lib/pairing'
import { useToast } from '../../../lib/toast'
import logo from '../../../../public/favicon.svg?raw'

/** How long typing has to pause before the address is saved. */
const SETTLE_MS = 800

/** ParleyPort's own command for a relay behind a reverse proxy. */
const OWN_RELAY = 'docker run -d --name parleyport -p 8760:8760 -p 8760:8760/udp junkerderprovinz/parleyport:latest'

/** The logo the route picture draws for both instances. */
const MARK = `data:image/svg+xml,${encodeURIComponent(logo)}`

/**
 * Which relay carries the group: the project's, one of the owner's own, this
 * instance serving it, or none. GlimStone's card draws it, and this keeps the
 * setting and saves every control on its own.
 */
export function RelayCard({ group, relay, stage, hueIndex, onRelay, onRefresh }: {
  group: ConnectInfo
  relay: RelayConfig
  stage: PairStage
  hueIndex: number
  onRelay: (r: RelayConfig) => void
  onRefresh: () => void
}) {
  const { t, lang } = useT()
  const push = useToast()
  // The route just picked, until the engine has stored it.
  const [picked, setPicked] = useState<RelayForm | null>(null)
  const form: RelayForm = picked ?? relayFormOf(relay)
  // The field holds the own relay's address on that route and this
  // instance's outside address while it serves.
  const stored = form === 'instance' ? relay.serveUrl : relay.relayUrl
  const [address, setAddress] = useState(stored)
  const [addressError, setAddressError] = useState<string | undefined>()
  const typing = useRef(false)
  // Counts keystrokes, so only the save of the last one ends the typing.
  const edits = useRef(0)
  const timer = useRef<number | undefined>(undefined)

  // The page reads the relay again whenever the group changes, which must not undo what is being typed.
  useEffect(() => {
    if (!typing.current) setAddress(stored)
  }, [stored])
  useEffect(() => () => window.clearTimeout(timer.current), [])

  // ArrowLoop's own words, which the phone and the settings search share and
  // which translate "relay" where GlimStone's tables keep the English word.
  const text = useMemo(
    (): RelayCardText => ({
      title: t('relay.title'),
      hint: t('relay.hint'),
      project: t('relay.project'),
      own: t('relay.own'),
      instance: t('relay.instanceName'),
      projectSentence: t('relay.projectSentence'),
      projectLimits: t('relay.projectLimit'),
      ownSentence: t('relay.ownSentence'),
      instanceSentence: t('relay.instanceSub'),
      needLabel: t('relay.needLabel'),
      ownNeed: t('relay.ownNeed'),
      instanceNeed: t('relay.instanceNeed'),
      address: t('relay.address'),
      plaintextWarning: t('relay.plaintextWarning'),
      serveAddress: t('relay.serveAddress'),
      serveClients: t('relay.serveClients'),
      instanceCert: t('relay.instanceCert'),
      instanceCertTip: t('relay.instanceCertTip'),
      e2e: t('relay.e2e'),
      e2eTip: t('relay.e2eTip'),
      connected: t('relay.connected'),
      notConnected: t('relay.notConnected'),
      noGroup: t('relay.noGroup'),
      usedToday: t('relay.usedToday'),
      usedTodayOpen: t('relay.usedTodayOpen'),
      seesTitle: t('relay.seesTitle'),
      seesLead: t('relay.seesLead'),
      seesLabel: t('relay.seesLabel'),
      sees: t('relay.sees'),
      notSeesLabel: t('relay.notSeesLabel'),
      notSees: t('relay.notSees'),
      close: t('common.close'),
      setupTitle: t('relay.setupTitle'),
      checkTitle: t('pairing.relayCheckOpen'),
      checkLead: t('pairing.relayCheckLead'),
      checkProject: t('pairing.relayCheckProject'),
      checkOwn: t('pairing.relayCheckOwn'),
      checkFilter: t('pairing.relayCheckFilter'),
      checkAgain: t('pairing.checkAgain'),
      yourNetwork: t('relay.diagramYourNetwork'),
      otherNetwork: t('relay.diagramOtherNetwork'),
      relay: t('relay.diagramRelay'),
      picRelay: t('relay.pic.relay'),
      picInstance: t('relay.pic.instance'),
      selfHosted: t('relay.pic.selfHosted'),
      runOwn: relayCardText(lang).runOwn,
      copy: t('common.copy'),
      copied: t('common.copied'),
    }),
    [t, lang],
  )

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
        .saveRelay(form === 'instance' ? { serveUrl: next } : { relayUrl: next })
        .then(onRelay)
        .catch((e: unknown) => setAddressError(refusalText(t, e)))
        .finally(() => {
          if (edit === edits.current) typing.current = false
        })
    }, SETTLE_MS)
  }

  return (
    <GlimRelayCard
      text={text}
      app="ArrowLoop"
      mark={MARK}
      lang={lang}
      form={form}
      projectHost={relayHost(relay.projectRelayUrl)}
      ownRelay={OWN_RELAY}
      address={address}
      addressError={addressError}
      connected={relay.connected}
      grouped={group.active}
      paired={stage !== 'unpaired'}
      usage={relay.usage}
      canServe={relay.canServe}
      serving={relay.serve}
      serveClients={relay.serveClients}
      onPick={pick}
      onAddress={type}
      onRefresh={onRefresh}
      hueIndex={hueIndex}
    />
  )
}
