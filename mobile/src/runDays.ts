import type { DayCount } from "./api";

/** A day as the engine's statistics name it, in local time. */
export function dayKey(at: Date): string {
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
}

/**
 * One column per day of the window, oldest first and today last, with the
 * runs of every row of a day summed. A day without a row is a day without runs.
 */
export function runColumns(rows: DayCount[], days: number, now: Date = new Date()): DayCount[] {
  const summed = new Map<string, DayCount>();
  for (const row of rows) {
    const was = summed.get(row.day);
    summed.set(row.day, { day: row.day, runs: (was?.runs ?? 0) + row.runs, failed: (was?.failed ?? 0) + row.failed });
  }
  return Array.from({ length: days }, (_, index) => {
    const day = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1 - index)));
    return summed.get(day) ?? { day, runs: 0, failed: 0 };
  });
}
