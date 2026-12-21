import type { RelayCardText, RelayRoute, RelayUsage } from '@glimstone/core/relayCard'

import type { Translate } from './i18n.data.ts'

/**
 * The relay card's words from ArrowLoop's own tables, which the browser and
 * the phone share. An instance that follows the relay `follows` serves keeps
 * its own way picked, so the words of that way name the instance instead, and
 * a self-hosted relay taken over from the instance `from` names where it came from.
 */
export function relayText(t: Translate, follows = '', from = ''): RelayCardText {
  const text = words(t)
  if (!follows && from) {
    return { ...text, okOwn: t('relay.okTaken', { name: from }), ownSentence: t('relay.takenSentence', { name: from }) }
  }
  if (!follows) return text
  const ok = t('relay.okFollowed', { name: follows })
  return {
    ...text,
    okProject: ok,
    okOwn: ok,
    projectSentence: t('relay.followedSentence', { name: follows }),
    projectLimits: '',
    moreProject: t('relay.moreFollowed', { name: follows }),
    moreOwn: t('relay.moreFollowed', { name: follows }),
    setupProject: t('relay.setupFollowed', { name: follows }),
    checkProjectFilter: t('relay.checkFollowedFilter', { name: follows }),
    routeYggdrasil: text.routeYggdrasilInstance,
    routeYggdrasilOwn: text.routeYggdrasilInstance,
  }
}

/** The ways the files of the approved members take, each once, for the badges at the relay card's top. */
export function memberRoutes(members: readonly { approved: boolean; route?: RelayRoute }[]): RelayRoute[] {
  return [...new Set(members.flatMap((m) => (m.approved && m.route ? [m.route] : [])))]
}

/** Today's count, which belongs to ParleyPort and not to the relay an instance follows. */
export function relayUsageShown(relay: { follows?: string; usage?: RelayUsage }): RelayUsage | undefined {
  return relay.follows ? undefined : relay.usage
}

function words(t: Translate): RelayCardText {
  return {
    title: t('relay.title'),
    project: t('relay.project'),
    own: t('relay.own'),
    instance: t('relay.instance'),
    ownTitle: t('relay.ownTitle'),
    projectSub: t('relay.projectSub'),
    ownSub: t('relay.ownSub'),
    instanceSub: t('relay.instanceSub'),
    projectSentence: t('relay.projectSentence'),
    projectLimits: t('relay.projectLimits'),
    ownSentence: t('relay.ownSentence'),
    instanceSentence: t('relay.instanceSentence'),
    followedSentence: t('relay.followedSentence'),
    usedToday: t('relay.usedToday'),
    usedTodayOpen: t('relay.usedTodayOpen'),
    noLimitOwn: t('relay.noLimitOwn'),
    noLimitLan: t('relay.noLimitLan'),
    noLimitYggdrasil: t('relay.noLimitYggdrasil'),
    address: t('relay.address'),
    addressExample: t('relay.addressExample'),
    serveAddress: t('relay.serveAddress'),
    serveUnset: t('relay.serveUnset'),
    proxy: t('relay.proxy'),
    proxyExample: t('relay.proxyExample'),
    proxyHint: t('relay.proxyHint'),
    plaintextWarning: t('relay.plaintextWarning'),
    connected: t('relay.connected'),
    notConnected: t('relay.notConnected'),
    checking: t('relay.checking'),
    addressMissing: t('relay.addressMissing'),
    noGroup: t('relay.noGroup'),
    okProject: t('relay.okProject'),
    okOwn: t('relay.okOwn'),
    okInstance: t('relay.okInstance'),
    okFollowed: t('relay.okFollowed'),
    failProject: t('relay.failProject'),
    failOwn: t('relay.failOwn'),
    failInstance: t('relay.failInstance'),
    unsetOwn: t('relay.unsetOwn'),
    checkingSaid: t('relay.checkingSaid'),
    checkAgain: t('relay.checkAgain'),
    more: t('relay.more'),
    moreProject: t('relay.moreProject'),
    moreOwn: t('relay.moreOwn'),
    moreInstance: t('relay.moreInstance'),
    moreFollowed: t('relay.moreFollowed'),
    groupInfo: t('relay.groupInfo'),
    groupSetup: t('relay.groupSetup'),
    routesLead: t('relay.routesLead'),
    routeLan: t('relay.routeLan'),
    routeYggdrasil: t('relay.routeYggdrasil'),
    routeYggdrasilOwn: t('relay.routeYggdrasilOwn'),
    routeYggdrasilInstance: t('relay.routeYggdrasilInstance'),
    routeRelay: t('relay.routeRelay'),
    viaLan: t('pairing.routeLan'),
    viaYggdrasil: t('pairing.routeYggdrasil'),
    viaRelay: t('pairing.routeRelay'),
    setupTitle: t('relay.setupTitle'),
    setupProject: t('relay.setupProject'),
    setupOwnInstall: t('relay.setupOwnInstall'),
    setupOwnReach: t('relay.setupOwnReach'),
    setupOwnAddress: t('relay.setupOwnAddress'),
    commandLabel: t('relay.commandLabel'),
    copy: t('common.copy'),
    copied: t('common.copied'),
    setupInstanceReach: t('relay.setupInstanceReach'),
    setupInstancePath: t('relay.setupInstancePath'),
    setupInstanceDone: t('relay.setupInstanceDone'),
    setupFollowed: t('relay.setupFollowed'),
    e2eTitle: t('relay.e2eTitle'),
    e2e: t('relay.e2e'),
    seesTitle: t('relay.seesTitle'),
    seesLead: t('relay.seesLead'),
    seesFor: t('relay.seesFor'),
    seesSize: t('relay.seesSize'),
    seesIp: t('relay.seesIp'),
    notSeesTitle: t('relay.notSeesTitle'),
    notSeesContent: t('relay.notSeesContent'),
    notSeesFiles: t('relay.notSeesFiles'),
    notSeesWords: t('relay.notSeesWords'),
    checkTitle: t('relay.checkTitle'),
    checkLead: t('relay.checkLead'),
    checkInternet: t('relay.checkInternet'),
    checkProjectFilter: t('relay.checkProjectFilter'),
    checkOwnRunning: t('relay.checkOwnRunning'),
    checkOwnFilter: t('relay.checkOwnFilter'),
    checkInstanceReach: t('relay.checkInstanceReach'),
    checkInstanceProxy: t('relay.checkInstanceProxy'),
    checkInstanceFirewall: t('relay.checkInstanceFirewall'),
    checkFollowedFilter: t('relay.checkFollowedFilter'),
    close: t('common.close'),
    yourNetwork: t('relay.yourNetwork'),
    otherNetwork: t('relay.otherNetwork'),
    relay: t('relay.relay'),
    selfHosted: t('relay.selfHosted'),
    picRelay: t('relay.picRelay'),
    picInstance: t('relay.picInstance'),
  }
}
