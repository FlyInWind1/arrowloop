// A job's durations as Go spells them, "90s" or "1m30s", split into the number
// and the unit a field shows. The web's QuietPeriod reads them the same way.

import { dayUnit } from "@glimstone/core/autoBackupCard";

export type DurationUnit = "s" | "m" | "h";

export const DURATION_UNITS: readonly DurationUnit[] = ["s", "m", "h"];

const SECONDS: Record<DurationUnit, number> = { s: 1, m: 60, h: 3600 };

/**
 * A whole number in one unit stays as it was written. Any other spelling keeps
 * its total in the largest unit that loses nothing, a bare number means
 * seconds, and a text that is no duration reads as none.
 */
export function readDuration(written: string): { amount: number; unit: DurationUnit } {
  const text = written.trim();
  const whole = /^(\d+)([hms]?)$/.exec(text);
  if (whole) return { amount: Number(whole[1]), unit: (whole[2] || "s") as DurationUnit };
  if (!/^(\d+(\.\d+)?[hms])+$/.test(text)) return { amount: 0, unit: "s" };
  const parts = text.matchAll(/([\d.]+)([hms])/g);
  const seconds = Math.round([...parts].reduce((sum, [, n, unit]) => sum + Number(n) * SECONDS[unit as DurationUnit], 0));
  const unit = seconds === 0 ? "s" : seconds % SECONDS.h === 0 ? "h" : seconds % SECONDS.m === 0 ? "m" : "s";
  return { amount: seconds / SECONDS[unit], unit };
}

/** The duration as Go spells it, empty for none. */
export function writeDuration(amount: number, unit: DurationUnit): string {
  return amount > 0 ? `${amount}${unit}` : "";
}

/** "day" or "days" for that many, or nothing on a phone whose engine cannot count units. */
export function dayWord(count: number, lang: string): string {
  try {
    return dayUnit(count, lang);
  } catch {
    return "";
  }
}
