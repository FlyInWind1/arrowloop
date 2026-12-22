// What the settings search knows: every card on every tile, and the name and
// (i) text of the rows on it, as translation keys, so it searches in the
// reader's language. It is written by hand because the cards take their
// strings from several files; searchIndex.test.ts holds each tile's card
// titles to its page.
import type { TranslationKey } from '../../lib/i18n'
import type { TileId } from '../../lib/routes'

export interface SearchRow {
  key: TranslationKey
  hint?: TranslationKey
}

export interface SearchCard {
  title: TranslationKey
  hint?: TranslationKey
  rows: SearchRow[]
  /** Further text on the card that is searched but never shown as a result. */
  body?: TranslationKey[]
}

const SIDEBAR_ROW: SearchRow = { key: 'settings.showInSidebar', hint: 'settings.showInSidebarHint' }

export const SETTINGS_INDEX: Record<TileId, SearchCard[]> = {
  general: [
    {
      title: 'settings.thisComputer',
      rows: [
        { key: 'window.tray', hint: 'window.trayHint' },
        { key: 'window.close', hint: 'window.closeHint' },
        { key: 'window.minimise', hint: 'window.minimiseHint' },
        { key: 'start.withSystem', hint: 'start.withSystemHint' },
      ],
    },
    {
      title: 'autoBackup.title',
      hint: 'autoBackup.hint',
      rows: [
        { key: 'autoBackup.on' },
        { key: 'autoBackup.everyDays', hint: 'autoBackup.everyDaysHint' },
        { key: 'autoBackup.at', hint: 'autoBackup.atHint' },
        { key: 'autoBackup.keep', hint: 'autoBackup.keepHint' },
        { key: 'autoBackup.folder', hint: 'autoBackup.folderHint' },
        { key: 'autoBackup.latest' },
        { key: 'backup.title', hint: 'backup.hint' },
      ],
      body: ['backup.export', 'backup.import', 'backup.importOthers', 'backup.password', 'backup.secrets'],
    },
    {
      title: 'settings.workload',
      rows: [
        { key: 'engine.bwlimit', hint: 'engine.bwlimitHint' },
        { key: 'engine.parallel', hint: 'engine.parallelHint' },
        { key: 'engine.history', hint: 'engine.historyHint' },
      ],
    },
    {
      title: 'nav.history',
      rows: [
        { key: 'history.keepForever', hint: 'history.keepForeverHint' },
        { key: 'history.keepFor', hint: 'history.keepHint' },
        { key: 'history.deleteOld', hint: 'history.deleteOldHint' },
      ],
    },
    { title: 'systemLog.title', hint: 'systemLog.hint', rows: [] },
  ],
  look: [
    {
      title: 'look.appearance',
      rows: [
        { key: 'look.language' },
        { key: 'look.zoom', hint: 'look.zoomHint' },
        { key: 'look.design' },
        { key: 'look.corners', hint: 'look.cornersHint' },
        { key: 'look.layout', hint: 'look.layoutHint' },
        { key: 'look.motion', hint: 'look.motionHint' },
        { key: 'look.jobView', hint: 'look.jobViewHint' },
        { key: 'look.tileOrder', hint: 'look.tileOrderHint' },
      ],
    },
    {
      title: 'look.labels',
      hint: 'look.labelsHint',
      rows: [
        { key: 'look.labelsButtons' },
        { key: 'look.labelsSidebar' },
        { key: 'look.labelsTabs' },
      ],
    },
    {
      title: 'look.labelsSidebar',
      hint: 'look.sidebarHint',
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
        { key: 'look.palette', hint: 'look.paletteHint' },
      ],
    },
  ],
  sync: [
    {
      title: 'automatic.title',
      rows: [{ key: 'automatic.pause', hint: 'automatic.pauseHint' }],
    },

    {
      title: 'workload.retries',
      hint: 'retry.hint',
      rows: [
        { key: 'retry.attempts', hint: 'retry.attemptsHint' },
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
    { title: 'targets.pageCard', rows: [SIDEBAR_ROW, { key: 'nav.targets' }, { key: 'targets.drives' }] },
    { title: 'shares.title', hint: 'shares.hint', rows: [{ key: 'shares.add' }], body: ['shares.accessHint'] },
  ],
  instances: [{ title: 'targets.pageCard', rows: [SIDEBAR_ROW, { key: 'instances.title' }] }],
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
  ],
  pairing: [
    { title: 'pairing.howTitle', rows: [], body: ['pairing.step1Body', 'pairing.step3Body'] },
    { title: 'pairing.phraseTitle', hint: 'pairing.phraseHint', rows: [{ key: 'pairing.create' }, { key: 'pairing.enter' }, { key: 'pairing.show' }] },
    { title: 'nav.instances', hint: 'pairing.groupHint', rows: [{ key: 'pairing.pendingTitle', hint: 'pairing.pendingTip' }] },
    { title: 'pairing.thisInstance', rows: [{ key: 'pairing.nameLabel', hint: 'pairing.nameHint' }] },
    { title: 'relay.title', rows: [{ key: 'relay.project' }, { key: 'relay.own' }, { key: 'relay.instance' }, { key: 'relay.address' }], body: ['relay.routesLead'] },
    { title: 'fortress.title', rows: [], body: ['fortress.outBody', 'fortress.phraseWhere', 'fortress.changePhraseAbout'] },
  ],
  apps: [
    { title: 'apps.serverTitle', hint: 'apps.serverHint', rows: [] },
    { title: 'apps.desktopTitle', hint: 'apps.desktopHint', rows: [] },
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
