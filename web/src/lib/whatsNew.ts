// What each release brought (GlimStone, "First start and what's new"). After
// an update a glowing dot marks each change of every release since the one the
// browser had before, where it is drawn and on every link that leads there.
// The way is read from the change's address, so a change names where it is and
// nothing about how to get there.
//
// A release adds one entry at the top of RELEASES and its sentences under
// new.change.* in the translation tables.

import type { Translate, TranslationKey } from './i18n.data'

/** A change drawn on a page, marked on its element and on the way there. */
interface Placed {
  /** The value of data-new on the changed element, and what "seen" remembers. */
  id: string
  /**
   * The addresses the element is drawn at, as routes where `:name` stands for
   * any one segment. The first one with a link on its way is followed, so a
   * page that may be pinned names its sidebar address before its tile.
   */
  at: string[]
  /** Where "Go there" leads, for an address that names one entry. */
  go?: string
  /**
   * The data-new-way of the control that opens the window the change is drawn
   * in, so the dot waits on that control while the window is closed.
   */
  via?: string
  /** The page's name in the list, outermost first. */
  where: TranslationKey[]
  text: TranslationKey
  /** Labels the sentence quotes, read from the labels themselves so the two cannot disagree. */
  names?: Record<string, TranslationKey>
}

/** A change no page of the web interface draws, such as one in the phone app. Its dot stands in the list only. */
interface Unplaced {
  id: string
  at?: undefined
  text: TranslationKey
  names?: Record<string, TranslationKey>
}

export interface Release {
  /**
   * The last release without these changes. The number of the one that brings
   * them is decided when it is tagged; this one is known while they are
   * written.
   */
  after: string
  changes: (Placed | Unplaced)[]
}

export type Change = (Placed | Unplaced) & { after: string }
export type PlacedChange = Placed & { after: string }

export function placed(change: Change): change is PlacedChange {
  return change.at !== undefined
}

const JOBS: TranslationKey[] = ['nav.jobs']
const INSTANCES: TranslationKey[] = ['nav.instances']
const SETTINGS: TranslationKey[] = ['nav.settings']
const OVERVIEW: TranslationKey[] = ['nav.overview']

/** Every release that brought something new, newest first. */
export const RELEASES: Release[] = [
  {
    after: '3.5.0',
    changes: [
      {
        id: 'one-code-set',
        at: ['/settings/security'],
        where: ['nav.settings', 'settings.security'],
        text: 'new.change.oneCodeSet',
        names: { title: 'key.title' },
      },
      { id: 'start-over', text: 'new.change.startOver', names: { entry: 'job.startOver' } },
      {
        id: 'keep-versions',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.keepVersions',
        names: { tab: 'edit.part.deleted', field: 'edit.versions' },
      },
      { id: 'power-wait', text: 'new.change.powerWait', names: { place: 'settings.thisComputer' } },
      { id: 'phone-restore', text: 'new.change.phoneRestore' },
      { id: 'phone-lock', text: 'new.change.phoneLock' },
      {
        id: 'monthly-check',
        at: ['/settings/safety'],
        where: ['nav.settings', 'settings.safetyNet'],
        text: 'new.change.monthlyCheck',
        names: { check: 'settings.autoCheck', safety: 'settings.safetyNet' },
      },
      {
        id: 'sign-in-picture',
        at: ['/settings/look'],
        where: ['nav.settings', 'settings.look'],
        text: 'new.change.signInPicture',
        names: { look: 'settings.look' },
      },
      { id: 'search-magnifier', text: 'new.change.searchMagnifier', names: { settings: 'nav.settings' } },
    ],
  },
  {
    after: '3.4.0',
    changes: [
      {
        id: 'preview-sides',
        at: ['/jobs/:name'],
        via: 'job-preview',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.previewSides',
      },
      {
        id: 'preview-arrow',
        at: ['/jobs/:name'],
        via: 'job-preview',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.previewArrow',
      },
      {
        id: 'speed-unit',
        at: ['/settings/look'],
        where: ['nav.settings', 'settings.look'],
        text: 'new.change.speedUnit',
        names: { look: 'settings.look' },
      },
      {
        id: 'job-network',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.jobNetwork',
        names: { network: 'edit.network' },
      },
      {
        id: 'pattern-examples',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.patternExamples',
        names: { examples: 'patterns.examples' },
      },
      {
        id: 'reconnect-for',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.reconnectFor',
        names: { wait: 'edit.reconnectFor' },
      },
      {
        id: 'job-parts',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.jobGroups',
      },
      {
        id: 'one-password',
        at: ['/settings/security'],
        where: ['nav.settings', 'settings.security'],
        text: 'new.change.onePassword',
        names: { title: 'key.title' },
      },
      {
        id: 'sign-in-switch',
        at: ['/settings/security'],
        where: ['nav.settings', 'settings.security'],
        text: 'new.change.signInSwitch',
        names: { label: 'signInSwitch.label' },
      },
      { id: 'recovery-codes', text: 'new.change.recoveryCodes', names: { title: 'key.title' } },
      {
        id: 'copy-once',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.copyOnce',
        names: { option: 'mode.once' },
      },
      {
        id: 'compare-by',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.compareBy',
        names: { compare: 'engine.compareBy' },
      },
      { id: 'rclone-password', text: 'new.change.rclonePassword' },
      { id: 'maker-rules', text: 'new.change.makerRules', names: { rules: 'phone.makerRules' } },
      { id: 'unseal', text: 'new.change.unseal' },
    ],
  },
  {
    after: '3.3.0',
    changes: [
      {
        id: 'conflict-compare',
        at: ['/conflicts'],
        where: ['nav.conflicts'],
        text: 'new.change.conflictCompare',
        names: { compare: 'compare.open' },
      },
      { id: 'running-files', where: JOBS, text: 'new.change.runFiles' },
      { id: 'locked-folder', where: JOBS, text: 'new.change.lockedFolder', names: { unlock: 'jobs.unlock' } },
      {
        id: 'report-zip',
        at: ['/settings/info'],
        where: ['nav.settings', 'settings.info'],
        text: 'new.change.reportZip',
        names: { report: 'info.bugReport' },
      },
      {
        id: 'group-relay',
        at: ['/settings/pairing'],
        where: ['nav.settings', 'settings.pairing'],
        text: 'new.change.groupRelay',
      },
      {
        id: 'fortress-default',
        at: ['/settings/pairing'],
        where: ['nav.settings', 'settings.pairing'],
        text: 'new.change.fortressDefault',
      },
      { id: 'instance-jobs', at: ['/instances'], where: INSTANCES, text: 'new.change.instanceJobs' },
      { id: 'confirm-deletes', where: JOBS, text: 'new.change.confirmDeletes', names: { option: 'job.confirmDeletes' } },
      { id: 'optional-brakes', where: JOBS, text: 'new.change.optionalBrakes' },
      { id: 'remote-control', where: INSTANCES, text: 'new.change.remoteControl' },
      { id: 'instance-route', where: INSTANCES, text: 'new.change.instanceRoute' },
      { id: 'relay-proxy', text: 'new.change.relayProxy' },
      { id: 'backup-sign-ins', where: SETTINGS, text: 'new.change.backupSignIns' },
      { id: 'speed-limit', where: JOBS, text: 'new.change.speedLimit' },
      { id: 'run-history', where: OVERVIEW, text: 'new.change.runHistory' },
      { id: 'preview-table', where: JOBS, text: 'new.change.previewTable' },
      { id: 'job-list-compact', where: JOBS, text: 'new.change.jobListCompact' },
      { id: 'house-pictures', text: 'new.change.housePictures' },
      { id: 'job-way-glide', where: JOBS, text: 'new.change.jobWayGlide' },
      {
        id: 'served-relay',
        at: ['/settings/pairing'],
        where: ['nav.settings', 'settings.pairing'],
        text: 'new.change.servedRelay',
        names: { instance: 'relay.instance', pairing: 'settings.pairing' },
      },
      {
        id: 'interface-zoom',
        at: ['/settings/look'],
        where: ['nav.settings', 'settings.look'],
        text: 'new.change.interfaceZoom',
        names: { size: 'look.zoom', look: 'settings.look' },
      },
      {
        id: 'shadow-copy',
        at: ['/settings/general'],
        where: ['nav.settings', 'settings.general'],
        text: 'new.change.shadowCopy',
        names: { always: 'window.shadowAlways', general: 'settings.general' },
      },
      { id: 'preview-flip', where: JOBS, text: 'new.change.previewFlip' },
      { id: 'run-log-times', text: 'new.change.runLogTimes' },
      { id: 'next-run-left', text: 'new.change.nextRunLeft' },
      { id: 'live-bwlimit', text: 'new.change.liveBwLimit' },
      { id: 'armv7-apk', text: 'new.change.armv7' },
    ],
  },
  {
    after: '3.2.0',
    changes: [
      {
        id: 'fortress-pairing',
        at: ['/settings/pairing'],
        where: ['nav.settings', 'settings.pairing'],
        text: 'new.change.fortressPairing',
        names: { fortress: 'fortress.title', pairing: 'settings.pairing' },
      },
      {
        id: 'backup-targets',
        at: ['/settings/general'],
        where: ['nav.settings', 'settings.general'],
        text: 'new.change.backupTargets',
        names: { export: 'backup.export' },
      },
      {
        id: 'run-log',
        at: ['/jobs'],
        where: JOBS,
        text: 'new.change.runLog',
        names: { log: 'jobs.runLog' },
      },
      {
        id: 'jotta-sections',
        at: ['/settings/targets'],
        where: ['nav.settings', 'nav.targets'],
        text: 'new.change.jottaSections',
      },
      {
        id: 'check-after-run',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.checkAfterRun',
        names: { option: 'edit.checkAfterRun', anomalies: 'nav.anomalies' },
      },
      {
        id: 'preview-progress',
        at: ['/jobs/:name'],
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.previewProgress',
        names: { preview: 'jobs.preview' },
      },
      { id: 'phone-sync-progress', text: 'new.change.phoneSyncProgress' },
      {
        id: 'list-file-edit',
        at: ['/settings/sync'],
        where: ['nav.settings', 'settings.sync'],
        text: 'new.change.listFileEdit',
        names: { edit: 'action.edit', lists: 'engine.sets', sync: 'settings.sync' },
      },
      {
        id: 'ground-tone',
        at: ['/settings/look'],
        where: ['nav.settings', 'settings.look'],
        text: 'new.change.groundTone',
        names: { tone: 'look.tone', look: 'settings.look', neutral: 'look.toneNeutral', strong: 'look.toneStrong' },
      },
      // No page draws the two fields it names, so it stands in the list only.
      { id: 'reconnect-tries', text: 'new.change.reconnectTries' },
      // Only the desktop app updates itself, and the list reaches it from a browser too.
      { id: 'update-restart', text: 'new.change.updateRestart', names: { restart: 'update.restartNow' } },
      // A dot on a give button would read as a request, so this one stands in the list only.
      { id: 'lightning', text: 'new.change.lightning' },
    ],
  },
  {
    after: '3.1.0',
    changes: [
      {
        id: 'shared-folders',
        at: ['/settings/targets'],
        where: ['nav.settings', 'nav.targets'],
        text: 'new.change.sharedFolders',
        names: { shares: 'shares.title', targets: 'nav.targets' },
      },
      {
        id: 'fortress-card',
        at: ['/settings/pairing'],
        where: ['nav.settings', 'settings.pairing'],
        text: 'new.change.fortressCard',
        names: { fortress: 'fortress.title', pairing: 'settings.pairing', integrations: 'settings.integrations' },
      },
      {
        id: 'paired-device-target',
        at: ['/targets', '/settings/targets'],
        via: 'connect',
        where: ['nav.targets'],
        text: 'new.change.pairedDevice',
        names: { peer: 'provider.peer' },
      },
      {
        id: 'job-chain',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.jobChain',
        names: { then: 'edit.then' },
      },
      {
        id: 'apps-listen',
        text: 'new.change.appsListen',
      },
      {
        id: 'keep-links',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.keepLinks',
        names: { option: 'edit.links' },
      },
      {
        id: 'job-list-tools',
        at: ['/jobs'],
        where: JOBS,
        text: 'new.change.jobListTools',
        names: { filter: 'list.filter', sort: 'list.sort' },
      },
    ],
  },
  {
    after: '3.0.0',
    changes: [
      {
        id: 'list-files',
        at: ['/settings/sync'],
        where: ['nav.settings', 'settings.sync'],
        text: 'new.change.listFiles',
        names: { lists: 'engine.sets', sync: 'settings.sync' },
      },
      {
        id: 'ignore-denied',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.ignoreDenied',
        names: { option: 'edit.ignoreDenied' },
      },
      {
        id: 'target-flags',
        at: ['/targets', '/settings/targets'],
        via: 'connect',
        where: ['nav.targets'],
        text: 'new.change.targetFlags',
        names: { field: 'targets.flags', more: 'targets.moreSettings' },
      },
    ],
  },
  {
    after: '2.9.0',
    changes: [
      {
        id: 'new-job-short',
        at: ['/jobs'],
        where: ['nav.jobs'],
        text: 'new.change.newJobShort',
        names: { add: 'edit.add', advanced: 'edit.advanced' },
      },
      {
        id: 'look-layout',
        at: ['/settings/look'],
        where: ['nav.settings', 'settings.look'],
        text: 'new.change.lookLayout',
        names: { layout: 'look.layout', cards: 'look.layoutCards', flat: 'look.layoutFlat' },
      },
      {
        id: 'look-light',
        at: ['/settings/look'],
        where: ['nav.settings', 'settings.look'],
        text: 'new.change.lookLight',
        names: { lighting: 'look.lighting', icons: 'look.glyphs' },
      },
      {
        id: 'job-page-more',
        at: ['/jobs/:name'],
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.jobPageMore',
        names: { more: 'list.more', preview: 'jobs.preview', check: 'jobs.check' },
      },
      {
        id: 'wrap-pick',
        at: ['/targets', '/settings/targets'],
        via: 'connect',
        where: ['nav.targets'],
        text: 'new.change.wrapPick',
        names: { encrypted: 'provider.crypt', union: 'provider.union', combine: 'provider.combine' },
      },
      {
        id: 'target-id',
        at: ['/targets', '/settings/targets'],
        where: ['nav.targets'],
        text: 'new.change.targetId',
        names: { id: 'targets.remoteId' },
      },
      {
        id: 'at-start-due',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.atStartDue',
        names: { option: 'edit.runAtStart', due: 'atStart.due' },
      },
      {
        id: 'system-log',
        text: 'new.change.systemLog',
        names: { systemLog: 'systemLog.title', general: 'settings.general' },
      },
      { id: 'shared-lists-include', text: 'new.change.sharedListsInclude' },
      {
        id: 'shared-lists-form',
        text: 'new.change.sharedListsForm',
        names: { newList: 'sets.newList', manage: 'sets.manage' },
      },
      {
        id: 'history-keep',
        text: 'new.change.historyKeep',
        names: { history: 'nav.history', general: 'settings.general' },
      },
      { id: 'run-transferred', text: 'new.change.runTransferred', names: { history: 'nav.history' } },
      {
        id: 'root-target',
        text: 'new.change.rootTarget',
        names: { wholeDisk: 'phone.rootTarget', rootCard: 'phone.rootCard' },
      },
    ],
  },
  {
    after: '2.8.0',
    changes: [
      {
        id: 'sign-in',
        at: ['/settings/security'],
        where: ['nav.settings', 'settings.security'],
        text: 'new.change.signIn',
      },
      {
        id: 'api-tokens',
        at: ['/settings/security'],
        where: ['nav.settings', 'settings.security'],
        text: 'new.change.apiTokens',
      },
      {
        id: 'sessions',
        at: ['/settings/security'],
        where: ['nav.settings', 'settings.security'],
        text: 'new.change.sessions',
      },
      {
        id: 'password-question',
        at: ['/settings/security'],
        where: ['nav.settings', 'settings.security'],
        text: 'new.change.passwordQuestion',
      },
      { id: 'public-url', text: 'new.change.publicUrl' },
      { id: 'trusted-wifi', text: 'new.change.trustedWifi' },
      { id: 'automation-start', text: 'new.change.automationStart' },
      { id: 'update-now', text: 'new.change.updateNow' },
      {
        id: 'notify-tile',
        at: ['/settings/notifications'],
        where: ['nav.settings', 'settings.notifications'],
        text: 'new.change.notifyTile',
        names: { notifications: 'settings.notifications' },
      },
      { id: 'phone-vpn', text: 'new.change.phoneVpn' },
      { id: 'phone-tolerance', text: 'new.change.phoneTolerance' },
      {
        id: 'internxt-two-factor',
        at: ['/targets', '/settings/targets'],
        via: 'connect',
        where: ['nav.targets'],
        text: 'new.change.internxtTwoFactor',
        names: { code: 'opt.twoFactor', test: 'targets.check' },
      },
    ],
  },
  {
    after: '2.7.0',
    changes: [
      { id: 'desktop-cli', text: 'new.change.desktopCli' },
      {
        id: 'min-age',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.minAge',
        names: { option: 'edit.minAge' },
      },
      {
        id: 'vpn',
        at: ['/settings/integrations'],
        where: ['nav.settings', 'settings.integrations'],
        text: 'new.change.vpn',
        names: { integrations: 'settings.integrations' },
      },
      {
        id: 'appimage',
        at: ['/settings/apps'],
        where: ['nav.settings', 'settings.apps'],
        text: 'new.change.appimage',
        names: { apps: 'settings.apps' },
      },
      {
        id: 'download-buttons',
        at: ['/settings/apps'],
        where: ['nav.settings', 'settings.apps'],
        text: 'new.change.downloadButtons',
        names: { apps: 'settings.apps' },
      },
      { id: 'job-rename', text: 'new.change.jobRename' },
      // The rows stand on three pages, the targets, Integrations and the safety net.
      { id: 'connection-rows', text: 'new.change.connectionRows', names: { notConnected: 'targets.checkFailed' } },
      {
        id: 'run-length',
        at: ['/history'],
        where: ['nav.history'],
        text: 'new.change.runLength',
        names: { history: 'nav.history', runs: 'history.runs' },
      },
      { id: 'tray-memory', text: 'new.change.trayMemory' },
      { id: 'tablet-shell', text: 'new.change.tabletShell' },
      {
        id: 'notify-tiles',
        at: ['/settings/safety'],
        where: ['nav.settings', 'settings.safetyNet'],
        text: 'new.change.notifyTiles',
        names: { add: 'notify.add' },
      },
      {
        id: 'notify-shoutrrr',
        at: ['/settings/safety'],
        via: 'notify-add',
        where: ['nav.settings', 'settings.safetyNet'],
        text: 'new.change.notifyShoutrrr',
      },
      { id: 'tablet-landscape', text: 'new.change.tabletLandscape' },
      { id: 'hidden-folders', text: 'new.change.hiddenFolders', names: { show: 'pick.hidden' } },
      { id: 'only-files', text: 'new.change.onlyFiles', names: { only: 'edit.inclusions' } },
      {
        id: 'pause-automatic',
        text: 'new.change.pauseAutomatic',
        names: { pause: 'automatic.pause', more: 'list.more', jobs: 'nav.jobs' },
      },
      { id: 'discord-help', text: 'new.change.discordHelp', names: { help: 'info.help', info: 'settings.info' } },
      { id: 'trust-certificate', text: 'new.change.trustCertificate' },
      { id: 'kdrive-root', text: 'new.change.kdriveRoot' },
    ],
  },
  {
    after: '2.6.0',
    changes: [
      { id: 'fortress-join', text: 'new.change.fortressJoin', names: { integrations: 'settings.integrations' } },
      { id: 'fortress-jobs', text: 'new.change.fortressJobs' },
      { id: 'fortress-backup', text: 'new.change.fortressBackup' },
      { id: 'fortress-phrase', text: 'new.change.fortressPhrase', names: { integrations: 'settings.integrations' } },
      { id: 'fortress-remove', text: 'new.change.fortressRemove', names: { integrations: 'settings.integrations' } },
      // Open shows only on the card of another app.
      { id: 'fortress-open', text: 'new.change.fortressOpen' },
      { id: 'notify-many-channels', text: 'new.change.notifyManyChannels', names: { safetyNet: 'settings.safetyNet' } },
      { id: 'read-tokens', text: 'new.change.readTokens', names: { security: 'settings.security' } },
      { id: 'direct-lan', text: 'new.change.directLan' },
      {
        id: 'remote-jobs',
        at: ['/dashboard'],
        where: ['nav.overview'],
        text: 'new.change.remoteJobs',
        names: { overview: 'nav.overview' },
      },
      // The tiles stand in the provider picker, a window no address opens.
      { id: 'kdrive-dosya', text: 'new.change.kdriveDosya' },
      {
        id: 'apps-flatpak',
        at: ['/settings/apps'],
        where: ['nav.settings', 'settings.apps'],
        text: 'new.change.appsFlatpak',
      },
      {
        id: 'auto-update',
        at: ['/settings/info'],
        where: ['nav.settings', 'settings.info'],
        text: 'new.change.autoUpdate',
      },
    ],
  },
  {
    after: '2.5.0',
    changes: [
      {
        id: 'overview',
        at: ['/dashboard'],
        where: ['nav.overview'],
        text: 'new.change.overview',
        names: {
          overview: 'nav.overview',
          sidebar: 'look.labelsSidebar',
          settings: 'nav.settings',
          look: 'settings.look',
          appearance: 'phone.appearance',
        },
      },
      {
        id: 'pairing',
        at: ['/settings/pairing'],
        where: ['nav.settings', 'settings.pairing'],
        text: 'new.change.pairing',
        names: { pairing: 'settings.pairing', settings: 'nav.settings', instances: 'nav.instances' },
      },
      {
        id: 'import-others',
        at: ['/settings/general'],
        where: ['nav.settings', 'settings.general'],
        text: 'new.change.importOthers',
        names: { import: 'backup.import' },
      },
      {
        id: 'auto-backup',
        at: ['/settings/general'],
        where: ['nav.settings', 'settings.general'],
        text: 'new.change.autoBackup',
        names: { title: 'autoBackup.title' },
      },
      // The tile stands in the provider picker, a window no address opens.
      { id: 'oxicloud', text: 'new.change.oxicloud' },
      { id: 'flatpak', text: 'new.change.flatpak' },
      // Only the phone app reads the authorities installed on the phone.
      { id: 'user-cas', text: 'new.change.userCas' },
    ],
  },
  {
    after: '2.4.0',
    changes: [
      {
        id: 'job-order',
        at: ['/jobs'],
        where: JOBS,
        text: 'new.change.jobOrder',
        names: { history: 'nav.history', trash: 'nav.trash', conflicts: 'nav.conflicts' },
      },
      {
        id: 'jobs-view',
        at: ['/settings/look'],
        where: ['nav.settings', 'settings.look'],
        text: 'new.change.jobsCompact',
        names: {
          compact: 'jobs.view.compact',
          jobView: 'look.jobView',
          settings: 'nav.settings',
          look: 'settings.look',
          runNow: 'jobs.runNow',
          more: 'list.more',
        },
      },
      {
        id: 'oled',
        at: ['/settings/look'],
        where: ['nav.settings', 'settings.look'],
        text: 'new.change.oled',
        names: { oled: 'look.oled', design: 'look.design' },
      },
      {
        id: 'system-accent',
        at: ['/settings/look'],
        where: ['nav.settings', 'settings.look'],
        text: 'new.change.systemAccent',
        names: { accent: 'look.accent' },
      },
      // The sign-in page comes before the window that lists what is new.
      { id: 'sign-in-card', text: 'new.change.signInCard' },
      { id: 'api-job', text: 'new.change.apiJob' },
      { id: 'api-job-care', text: 'new.change.apiJobCare' },
      {
        id: 'list-heads',
        at: ['/history'],
        where: ['nav.history'],
        text: 'new.change.listHeads',
        names: { history: 'nav.history', trash: 'nav.trash', conflicts: 'nav.conflicts', anomalies: 'nav.anomalies' },
      },
      {
        id: 'tile-rows',
        at: ['/trash', '/conflicts'],
        where: ['nav.trash'],
        text: 'new.change.tileRows',
        names: { trash: 'nav.trash', conflicts: 'nav.conflicts', anomalies: 'nav.anomalies' },
      },
      {
        id: 'closed-findings',
        at: ['/history'],
        where: ['nav.history'],
        text: 'new.change.closedFindings',
        names: { anomalies: 'nav.anomalies', history: 'nav.history', runs: 'history.runs', files: 'history.files' },
      },
      // Every page has buttons, so the dot stands in the list only.
      { id: 'button-tint', text: 'new.change.buttonTint' },
    ],
  },
  {
    after: '2.3.0',
    changes: [
      {
        id: 'label-glyphs',
        at: ['/settings/look'],
        where: ['nav.settings', 'settings.look'],
        text: 'new.change.labelGlyphs',
        names: { labels: 'look.labels' },
      },
      // Every page has such buttons, so the dot stands in the list only.
      { id: 'button-glyphs', text: 'new.change.buttonGlyphs', names: { labels: 'look.labels' } },
      {
        id: 'version-card',
        at: ['/settings/info'],
        where: ['nav.settings', 'settings.info'],
        text: 'new.change.versionCard',
        names: { check: 'info.check' },
      },
      {
        id: 'fdroid-logo',
        at: ['/settings/apps'],
        where: ['nav.settings', 'settings.apps'],
        text: 'new.change.fdroidLogo',
      },
      { id: 'trash-bin', at: ['/trash'], where: ['nav.trash'], text: 'new.change.trashBin', names: { trash: 'nav.trash' } },
      // Below 600 pixels only, the phone app's case.
      { id: 'label-pairs', text: 'new.change.labelPairs', names: { labels: 'look.labels' } },
      // The sign-in page and a new install's welcome page come before the
      // window that lists what is new.
      { id: 'passkey-key', text: 'new.change.passkeyKey' },
      { id: 'welcome-motion', text: 'new.change.welcomeMotion' },
      // Drawn in the desktop app alone, which the list reaches from a browser too.
      { id: 'title-bar', text: 'new.change.titleBar' },
      // It shows only in the details of a run that met such a folder.
      { id: 'unread-folders', text: 'new.change.unreadFolders' },
    ],
  },
  {
    after: '2.2.0',
    changes: [
      {
        id: 'phone-job-editor',
        text: 'new.change.phoneJobEditor',
        names: { schedule: 'edit.schedule', sync: 'edit.cardSync', exclude: 'edit.exclude', useGlobal: 'edit.useGlobal' },
      },
      {
        id: 'job-window',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.jobWindow',
        names: { schedule: 'edit.schedule', matching: 'edit.matching', exclude: 'edit.exclude' },
      },
      {
        id: 'schedule-hs',
        at: ['/jobs/:name', '/settings/sync'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.scheduleKinds',
        names: {
          off: 'schedule.off',
          every: 'schedule.every',
          daily: 'schedule.daily',
          weekly: 'schedule.weekly',
          live: 'schedule.live',
          cron: 'schedule.cron',
        },
      },
      {
        id: 'manual-name',
        at: ['/jobs'],
        where: JOBS,
        text: 'new.change.manualName',
        names: { manual: 'jobs.schedule.manual' },
      },
      {
        id: 'target-switches',
        at: ['/targets', '/settings/targets'],
        via: 'connect',
        where: ['nav.targets'],
        text: 'new.change.targetSwitches',
        names: { encryption: 'targets.ftpTls' },
      },
      {
        id: 'target-setup-choice',
        at: ['/targets', '/settings/targets'],
        via: 'connect',
        where: ['nav.targets'],
        text: 'new.change.setupChoice',
      },
      {
        id: 'target-bucket',
        at: ['/targets', '/settings/targets'],
        via: 'connect',
        where: ['nav.targets'],
        text: 'new.change.bucketField',
      },
      {
        id: 'provider-marks',
        at: ['/targets', '/settings/targets'],
        via: 'connect',
        where: ['nav.targets'],
        text: 'new.change.providerMarks',
        names: { connect: 'targets.addStorage' },
      },
      {
        id: 'two-factor-once',
        at: ['/targets', '/settings/targets'],
        via: 'connect',
        where: ['nav.targets'],
        text: 'new.change.twoFactorOnce',
        names: { code: 'opt.twoFactor', test: 'targets.check' },
      },
      {
        id: 'target-in-use',
        at: ['/targets', '/settings/targets'],
        where: ['nav.targets'],
        text: 'new.change.targetInUse',
        names: { delete: 'action.delete' },
      },
      {
        id: 'smb-share',
        at: ['/targets', '/settings/targets'],
        via: 'connect',
        where: ['nav.targets'],
        text: 'new.change.smbShare',
        names: { share: 'opt.shareName', test: 'targets.check' },
      },
      {
        id: 'sftp-host-key',
        at: ['/targets', '/settings/targets'],
        via: 'connect',
        where: ['nav.targets'],
        text: 'new.change.hostKey',
        names: { test: 'targets.check', key: 'targets.hostKey' },
      },
    ],
  },
  {
    after: '2.1.0',
    changes: [
      {
        id: 'app-folders',
        text: 'new.change.appFolders',
        names: { add: 'phone.sharedAdd', settings: 'nav.settings', phone: 'phone.thisPhone' },
      },
      {
        id: 'newer-wins',
        at: ['/jobs/:name'],
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.newerWins',
        names: { option: 'edit.newerWins' },
      },
      { id: 'release-cards', text: 'new.change.releaseCards' },
      { id: 'installer', text: 'new.change.installer' },
    ],
  },
  {
    after: '1.9.0',
    changes: [
      {
        id: 'navigation',
        at: ['/jobs'],
        where: ['new.where.navigation'],
        text: 'new.change.navigation',
        names: {
          conflicts: 'nav.conflicts',
          anomalies: 'nav.anomalies',
          trash: 'nav.trash',
          targets: 'nav.targets',
          settings: 'nav.settings',
        },
      },
      { id: 'run-strip', at: ['/jobs'], where: JOBS, text: 'new.change.runStrip' },
      {
        id: 'job-page',
        at: ['/jobs/:name'],
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.jobPage',
      },
      {
        id: 'list-bar',
        at: ['/history'],
        where: ['nav.history'],
        text: 'new.change.listBar',
        names: {
          history: 'nav.history',
          filter: 'list.filter',
          search: 'list.search',
          files: 'history.files',
          runs: 'history.runs',
        },
      },
      {
        id: 'finding-cards',
        at: ['/anomalies'],
        where: ['nav.anomalies'],
        text: 'new.change.findingCards',
        names: { anomalies: 'nav.anomalies', more: 'anomaly.showMore' },
      },
      {
        id: 'learning',
        at: ['/anomalies'],
        where: ['nav.anomalies'],
        text: 'new.change.learning',
        names: { learning: 'anomaly.learn.title' },
      },
      {
        id: 'conflict-cards',
        at: ['/conflicts'],
        where: ['nav.conflicts'],
        text: 'new.change.conflictCards',
        names: { conflicts: 'nav.conflicts' },
      },
      {
        id: 'trash-actions',
        at: ['/trash'],
        where: ['nav.trash'],
        text: 'new.change.trashActions',
        names: { prune: 'trash.prune', empty: 'trash.emptyAll' },
      },
      {
        id: 'job-brakes',
        at: ['/jobs/:name'],
        via: 'edit-job',
        go: '/jobs',
        where: ['nav.jobs', 'new.where.jobPage'],
        text: 'new.change.jobBrakes',
        names: { brakes: 'job.brakes' },
      },
      { id: 'job-more', at: ['/jobs'], where: JOBS, text: 'new.change.jobMore', names: { more: 'list.more' } },
      {
        id: 'provider-names',
        at: ['/targets', '/settings/targets'],
        where: ['nav.targets'],
        text: 'new.change.providerNames',
        names: { connect: 'targets.addStorage' },
      },
      {
        id: 'target-rows',
        at: ['/targets', '/settings/targets'],
        where: ['nav.targets'],
        text: 'new.change.targetRows',
        names: {
          test: 'targets.check',
          connected: 'targets.checkOk',
          notConnected: 'targets.checkFailed',
          saved: 'notify.saved',
          change: 'notify.change',
        },
      },
      {
        id: 'settings-tiles',
        at: ['/settings/:tile'],
        go: '/settings',
        where: ['nav.settings'],
        text: 'new.change.settingsTiles',
        names: {
          settings: 'nav.settings',
          engine: 'settings.engine',
          general: 'settings.general',
          sync: 'settings.sync',
          safety: 'settings.safetyNet',
        },
      },
      {
        id: 'settings-search',
        at: ['/settings/:tile'],
        go: '/settings',
        where: ['nav.settings'],
        text: 'new.change.settingsSearch',
      },
      {
        id: 'tile-order',
        at: ['/settings/look'],
        where: ['nav.settings', 'settings.look'],
        text: 'new.change.tileOrder',
        names: { settings: 'nav.settings', reset: 'look.orderReset', look: 'settings.look' },
      },
      {
        id: 'anomalies-module',
        at: ['/settings/safety'],
        where: ['nav.settings', 'settings.safetyNet'],
        text: 'new.change.anomaliesModule',
        names: { anomalies: 'nav.anomalies', safety: 'settings.safetyNet' },
      },
      {
        id: 'info-tile',
        at: ['/settings/info'],
        where: ['nav.settings', 'settings.info'],
        text: 'new.change.infoTile',
        names: { info: 'settings.info', help: 'info.help' },
      },
      {
        id: 'login-reset',
        at: ['/settings/security'],
        where: ['nav.settings', 'settings.security'],
        text: 'new.change.loginReset',
      },
      {
        id: 'notify-channels',
        at: ['/settings/notifications'],
        where: ['nav.settings', 'settings.notifications'],
        text: 'new.change.notifyChannels',
        names: { notifications: 'settings.notifications', safety: 'settings.safetyNet' },
      },
    ],
  },
]

export const CHANGES: Change[] = RELEASES.flatMap((release) => release.changes.map((change) => ({ ...change, after: release.after })))

type Version = [number, number, number]

function parse(release: string): Version | null {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(release)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** The x.y.z a version starts from, so "v2.2.3-4-gabc" gives 2.2.3, or null for one without a number such as "dev". */
export function releaseNumber(version: string): string | null {
  const v = parse(version)
  return v ? v.join('.') : null
}

/** Whether a version is a release itself rather than a build between two tags. */
export function isRelease(version: string): boolean {
  return /^v?\d+\.\d+\.\d+$/.test(version.split('+')[0].trim())
}

/** Orders two release numbers, older first. */
export function compareReleases(a: string, b: string): number {
  const [x, y] = [parse(a) ?? [0, 0, 0], parse(b) ?? [0, 0, 0]]
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

/**
 * The release that brought a change: the oldest of `releases` past its
 * `after`, or undefined while none is, as in a build of what comes next.
 */
export function broughtBy(change: Change, releases: string[]): string | undefined {
  return releases
    .filter((release) => compareReleases(release, change.after) > 0)
    .sort(compareReleases)[0]
}

/** Whether a path is drawn at a route, segment by segment. */
export function matchRoute(route: string, path: string): boolean {
  const want = route.split('/').filter(Boolean)
  const have = path.split('/').filter(Boolean)
  return want.length === have.length && want.every((part, i) => part.startsWith(':') || part === have[i])
}

/** Whether `here` is one of the addresses a change is drawn at. */
export function isAt(change: PlacedChange, here: string): boolean {
  return change.at.some((route) => matchRoute(route, here))
}

/**
 * The addresses whose links lead from `here` towards `route`: the page and
 * every section above it. A link to where the reader is, or to a section they
 * are inside, leads nowhere new and is left out.
 */
export function trail(route: string, here: string): string[] {
  const parts = route.split('/').filter(Boolean)
  const steps = parts.map((_, i) => `/${parts.slice(0, i + 1).join('/')}`)
  const inside = (step: string) => {
    const depth = step.split('/').filter(Boolean).length
    return matchRoute(step, `/${here.split('/').filter(Boolean).slice(0, depth).join('/')}`)
  }
  return steps.filter((step) => !inside(step))
}

/** What a change says, with the labels it quotes in the reader's language. */
export function sentenceOf(t: Translate, change: Change): string {
  const names = Object.entries(change.names ?? {}).map(([name, key]) => [name, t(key)])
  return t(change.text, Object.fromEntries(names))
}

/** Where "Go there" leads for a change. */
export function goOf(change: PlacedChange): string {
  return change.go ?? change.at[0]
}
