import type { Translate } from './i18n.data'

/**
 * What to tell somebody about a failed call: the server's own words, except
 * where it answered with a code this interface says in the reader's language.
 * A refusal of the phone's native module carries its values as userInfo.
 */
export function errorText(t: Translate, e: unknown): string {
  const { code, values, userInfo } = (e ?? {}) as { code?: string; values?: Record<string, string>; userInfo?: Record<string, string> }
  if (code === 'target-in-use') return t('targets.inUse', values)
  if (code === 'target-name-taken') return t('targets.nameTaken', values)
  if (code === 'import-unknown') return t('import.unknown')
  if (code === 'import-old-profile') return t('import.oldProfile')
  if (code === 'import-encrypted') return t('import.encrypted')
  if (code === 'import-large') return t('import.large')
  if (code === 'backup-locked') return t('backup.locked')
  if (code === 'backup-password') return t('backup.wrongPassword')
  if (code === 'backup-busy') return t('backup.busy')
  if (code === 'backup-missing') return t('backup.missing', userInfo)
  if (code === 'wrongPassword') return t('login.wrong')
  if (code === 'held-again') return t('anomaly.heldAgain', values)
  if (code === 'group-side-outside') return t('job.sideOutside', values)
  if (code === 'group-side-share') return t('job.sideShare', values)
  if (code === 'group-side-private') return t('job.sidePrivate', values)
  if (code === 'group-commands') return t('job.commandsFixed', values)
  if (code === 'group-side-server') return t('job.sideServer')
  if (code === 'shadow-declined') return t('window.shadowDeclined')
  if (code === 'shadow-open-folder') return t('window.shadowOpenFolder')
  if (code === 'autostart-unavailable') return t('window.autostartUnavailable')
  if (code === 'secret-moved') return t('notify.secretMoved')
  if (code === 'history-taken') return t('settings.historyTaken', values)
  if (code === 'closedFromInstance' || code === 'closedThroughFortress') return t('error.onlyThere')
  if (code === 'instanceNeedsSignin') return t('instances.needsSignin')
  if (code === 'throttled') return t('login.locked')
  if (code === 'hostNoName') return t('hosts.noName')
  if (code === 'hostWorksAnyway') return t('hosts.worksAnyway')
  return (e as Error).message
}
