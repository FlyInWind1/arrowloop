import type { Failure } from "../../web/src/lib/failure";

/**
 * What tapping Unlock on a job does: opens the app that keeps the shared folder
 * locked, the one the job's last run met, so somebody can unlock it there.
 * A job running again, or whose last run ended otherwise, offers nothing.
 */
export function unlockFor(
  job: { running?: boolean; recent: { Failure?: Failure | null }[] },
  unlock: (folder: string) => Promise<void>,
): (() => Promise<void>) | undefined {
  const failure = job.recent[0]?.Failure;
  const folder = failure?.code === "folderLocked" ? failure.params?.folder : undefined;
  if (job.running || !folder) return undefined;
  return () => unlock(folder);
}
