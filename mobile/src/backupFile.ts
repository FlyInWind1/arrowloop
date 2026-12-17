/** The install's key as a backup carries it: locked with age to a password, or in the clear in an older one. */
export type BackupKey = { plain?: string; age?: string };

/** The targets as a backup carries them: locked with age to a password, or as rclone keeps them in an older one. */
export type BackupTargets = { plain?: Record<string, Record<string, string>>; age?: string };

/** A backup this app exported, which carries the engine's settings beside the jobs, the install's key and the targets. */
export interface OwnBackup {
  settings: unknown;
  config: unknown;
  /** Missing in a backup made without a password or by a version that did not carry the key. */
  appKey?: BackupKey;
  /** Missing in a backup made without a password or by a version that did not carry the targets. */
  targets?: BackupTargets;
}

/** The file this app exports, which carries the key and the targets only locked with a password, since it travels off the phone. */
export function ownBackupFile(
  settings: unknown,
  config: unknown,
  appKey: BackupKey | undefined,
  targets?: BackupTargets,
): string {
  return JSON.stringify(
    { kind: "arrowloop-settings", version: 1, settings, config, appKey: sealed(appKey), targets: sealed(targets) },
    null,
    2,
  );
}

function sealed(field: { age?: string } | undefined): { age: string } | undefined {
  return field?.age ? { age: field.age } : undefined;
}

/** The backup in text, or null for any other file. */
export function ownBackup(text: string): OwnBackup | null {
  try {
    const backup = JSON.parse(text) as {
      kind?: string;
      settings?: unknown;
      config?: unknown;
      appKey?: BackupKey;
      targets?: BackupTargets;
    };
    return backup.kind === "arrowloop-settings" && backup.settings && backup.config
      ? { settings: backup.settings, config: backup.config, appKey: backup.appKey, targets: backup.targets }
      : null;
  } catch {
    return null;
  }
}

/**
 * Starts an export, which the engine seals with the backup password when one
 * is set, so only an export without one asks for a password of its own.
 */
export async function startExport(
  backupLocked: () => Promise<boolean>,
  ask: () => void,
  save: (password: string) => unknown,
): Promise<void> {
  if (await backupLocked().catch(() => false)) save("");
  else ask();
}
