// What the settings search knows: every card on every tile, and the name and
// (i) text of the rows on it, as translation keys, so it searches in the
// reader's language. It is written by hand because the cards take their
// strings from several files; searchIndex.test.ts holds each tile's card
// titles to its page.
import type { TranslationKey } from '../../lib/i18n'
import type { TileId } from '../../lib/routes'

/** A row by its keys, or by the GlimStone part that draws it in words of its own. */
export type SearchRow = { key: TranslationKey; hint?: TranslationKey } | { part: 'speedUnit' } | { part: 'signInScene'; hint: TranslationKey }

export interface SearchCard {
  title: TranslationKey
  hint?: TranslationKey
  rows: SearchRow[]
  /** Further text on the card that is searched but never shown as a result. */
  body?: TranslationKey[]
}

const SIDEBAR_ROW: SearchRow = { key: 'settings.showInSidebar' }

export const SETTINGS_INDEX: Record<TileId, SearchCard[]> = {
  general: [
    {
      title: 'settings.thisComputer',
      rows: [
        { key: 'window.tray', hint: 'window.trayHint' },
        { key: 'window.close', hint: 'window.closeHint' },
        { key: 'window.minimise', hint: 'window.minimiseHint' },
        { key: 'window.notOnBattery', hint: 'window.notOnBatteryHint' },
        { key: 'window.notOnMetered', hint: 'window.notOnMeteredHint' },
        { key: 'start.withSystem', hint: 'start.withSystemHint' },
      ],
    },
    {
      title: 'autoBackup.title',
      hint: 'autoBackup.hint',
      rows: [
        { key: 'autoBackup.on' },
        { key: 'autoBackup.everyDays' },
        { key: 'autoBackup.at' },
        { key: 'autoBackup.keep' },
        { key: 'autoBackup.folder', hint: 'autoBackup.folderHint' },
        { key: 'autoBackup.latest' },
        { key: 'backup.title', hint: 'backup.hint' },
      ],
      body: ['backup.export', 'backup.import', 'backup.importOthers', 'backup.password', 'backup.secrets', 'backup.tokens'],
    },
    {
      title: 'settings.workload',
      rows: [
        { key: 'engine.bwlimit' },
        { key: 'engine.parallel' },
        { key: 'engine.history', hint: 'engine.historyHint' },
      ],
    },
    {
      title: 'nav.history',
      rows: [
        { key: 'history.keepForever' },
        { key: 'history.keepFor' },
        { key: 'history.deleteOld' },
      ],
    },
    { title: 'systemLog.title', hint: 'systemLog.hint', rows: [] },
  ],
  look: [
    {
      title: 'look.appearance',
      rows: [
        { key: 'look.language' },
        { part: 'speedUnit' },
        { key: 'look.zoom', hint: 'look.zoomHint' },
        { key: 'look.design' },
        { key: 'look.corners' },
        { key: 'look.layout', hint: 'look.layoutHint' },
        { key: 'look.motion', hint: 'look.motionHint' },
        { key: 'look.jobView' },
        { key: 'look.tileOrder', hint: 'look.tileOrderHint' },
        { part: 'signInScene', hint: 'look.signInHint' },
      ],
    },
    {
      title: 'look.labels',
      rows: [
        { key: 'look.labelsButtons' },
        { key: 'look.labelsSidebar' },
        { key: 'look.labelsTabs' },
      ],
    },
    {
      title: 'look.labelsSidebar',
      rows: [
        { key: 'nav.overview', hint: 'look.overviewHint' },
        { key: 'nav.targets', hint: 'look.pinTileHint' },
        { key: 'nav.instances', hint: 'look.pinTileHint' },
      ],
    },
    {
      title: 'look.colors',
      rows: [
        { key: 'look.accent' },
        { key: 'look.rainbowOn', hint: 'look.rainbowHint' },
        { key: 'look.rainbowReactive', hint: 'look.reactiveHint' },
        { key: 'look.rainbowRotate', hint: 'look.rotateHint' },
        { key: 'look.palette' },
      ],
    },
  ],
  sync: [
    {
      title: 'automatic.title',
      rows: [
        { key: 'automatic.pause', hint: 'automatic.pauseHint' },
        { key: 'retry.attempts', hint: 'retry.hint' },
        { key: 'retry.wait', hint: 'retry.waitHint' },
      ],
    },
    { title: 'engine.sets', hint: 'engine.setsHint', rows: [] },
  ],
  safety: [

    {
      title: 'nav.anomalies',
      rows: [
        { key: 'nav.anomalies', hint: 'anomaly.moduleHint' },
        { key: 'anomaly.failingAfter', hint: 'anomaly.failingAfterHint' },
        { key: 'anomaly.overdueDays', hint: 'anomaly.overdueDaysHint' },
        { key: 'anomaly.unusual', hint: 'anomaly.unusualHint' },
        { key: 'anomaly.notifyHeld', hint: 'anomaly.notifyHeldHint' },
        { key: 'anomaly.notifyNotes', hint: 'anomaly.notifyNotesHint' },
        { key: 'settings.autoCheck', hint: 'settings.autoCheckHint' },
      ],
    },
  ],
  notifications: [
    {
      title: 'settings.notifications',
      rows: [
        { key: 'notify.add' },
        { key: 'notify.when', hint: 'notify.onHint' },
        { key: 'notify.webhook', hint: 'notify.webhookFreeHint' },
        { key: 'notify.matrix', hint: 'notify.matrixHint' },
        { key: 'engine.matrixHome' },
        { key: 'engine.matrixRoom' },
        { key: 'engine.matrixToken' },
        { key: 'notify.smtp', hint: 'notify.smtpHint' },
        { key: 'notify.apprise', hint: 'notify.appriseHint' },
        { key: 'notify.healthchecks', hint: 'notify.healthchecksHint' },
        { key: 'notify.hcJobs', hint: 'notify.hcJobsHint' },
      ],
    },
  ],
  targets: [
    { title: 'targets.pageCard', rows: [SIDEBAR_ROW, { key: 'nav.targets' }] },
    { title: 'shares.title', hint: 'shares.hint', rows: [{ key: 'shares.add' }] },
  ],
  instances: [{ title: 'targets.pageCard', rows: [SIDEBAR_ROW, { key: 'nav.instances' }] }],
  integrations: [
    {
      title: 'vpn.title',
      hint: 'vpn.hint',
      rows: [{ key: 'vpn.jobs', hint: 'vpn.jobsHint' }],
      body: ['vpn.setUp', 'vpn.customHint', 'vpn.test'],
    },
  ],
  security: [
    { title: 'login.password', hint: 'password.hint', rows: [] },
    { title: 'signInSwitch.title', rows: [{ key: 'signInSwitch.label', hint: 'signInSwitch.hint' }] },
    { title: 'key.title', hint: 'key.hint', rows: [{ key: 'signin.tile.twoFactor.codes', hint: 'key.codesHint' }] },
    { title: 'twoFactor.title', hint: 'twoFactor.hint', rows: [] },
    { title: 'passkey.title', hint: 'passkey.hint', rows: [] },
    { title: 'readToken.title', rows: [{ key: 'readToken.add' }] },
    { title: 'hosts.title', hint: 'hosts.hint', rows: [{ key: 'hosts.name' }] },
  ],
  pairing: [
    { title: 'pairing.howTitle', rows: [], body: ['pairing.step1Body', 'pairing.step3Body'] },
    { title: 'pairing.phraseTitle', hint: 'pairing.phraseHint', rows: [{ key: 'pairing.create' }, { key: 'pairing.enter' }, { key: 'pairing.show' }] },
    {
      title: 'nav.instances',
      rows: [
        { key: 'pairing.pendingTitle', hint: 'pairing.pendingTip' },
        { key: 'pairing.nameLabel', hint: 'pairing.nameHint' },
      ],
    },
    { title: 'relay.title', rows: [{ key: 'relay.project' }, { key: 'relay.own' }, { key: 'relay.instance' }, { key: 'relay.address' }], body: ['relay.routesLead'] },
    { title: 'fortress.title', rows: [], body: ['fortress.outBody', 'fortress.phraseWhere', 'fortress.changePhraseAbout'] },
  ],
  apps: [
    { title: 'apps.serverTitle', rows: [] },
    { title: 'apps.desktopTitle', rows: [] },
    { title: 'apps.phoneTitle', hint: 'apps.phoneHint', rows: [] },
  ],
  info: [
    {
      title: 'about.version',
      hint: 'info.versionHint',
      rows: [{ key: 'update.auto', hint: 'update.autoHint' }, { key: 'info.check' }],
      body: ['update.autoContainerHint', 'info.glimstoneHint', 'info.rcloneHint'],
    },
    {
      title: 'info.help',
      hint: 'info.helpHint',
      rows: [{ key: 'info.manual' }, { key: 'info.bugReport' }],
      body: ['about.report'],
    },
    { title: 'about.title', rows: [], body: ['about.body'] },
  ],
}
