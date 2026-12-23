import { dayUnit } from "@glimstone/core/autoBackupCard";

/** "day" or "days" for that many, or nothing on a phone whose engine cannot count units. */
export function dayWord(count: number, lang: string): string {
  try {
    return dayUnit(count, lang);
  } catch {
    return "";
  }
}
