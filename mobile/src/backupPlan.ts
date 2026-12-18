/** The most slots the bar of kept copies draws; a larger count is scaled into them. */
export const MAX_SLOTS = 30;

/**
 * When the next backup is due: everyDays after the newest copy at the set
 * time, or the next time the clock passes it when there is none yet.
 */
export function nextBackup(latest: Date | null, everyDays: number, at: string, now: Date): Date {
  const [h, m] = at.split(":").map(Number);
  const next = new Date(latest ?? now);
  if (latest) next.setDate(next.getDate() + everyDays);
  next.setHours(h!, m!, 0, 0);
  while (next <= now) next.setDate(next.getDate() + 1);
  return next;
}

/** How many slots the bar has and how many of them are filled. */
export function backupSlots(stored: number, keep: number): { slots: number; filled: number } {
  const slots = Math.min(keep, MAX_SLOTS);
  const kept = Math.min(stored, keep);
  return { slots, filled: keep > MAX_SLOTS ? Math.round((kept / keep) * slots) : kept };
}
