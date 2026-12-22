/**
 * Whether a backup is locked with a password, which the restore then asks for.
 * Backups up to 3.4 lock only the install's key and the targets.
 */
export function backupLocked(text: string): boolean {
  try {
    const backup = JSON.parse(text)
    return [backup?.arrowloopBackup, backup?.appKey, backup?.targets].some((part) => typeof part?.age === 'string')
  } catch {
    return false
  }
}
