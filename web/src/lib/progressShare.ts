// No React and no api types, so the phone app can share it.

/**
 * How much of a job is done, from 0 to 1, or null without a total. A total
 * that is the last run's count stops short of full, since this one may hold
 * more, and once passed it is no total at all.
 */
export function progressShare(done: number, total: number, guess = false): number | null {
  if (total <= 0 || (guess && done > total)) return null
  return Math.min(guess ? 0.99 : 1, done / total)
}

/**
 * How much of a run or a reading is done, by the engine's own share where it
 * sends one, since only that counts the bytes of files still on their way.
 */
export function shareOf(at: { done?: number; total?: number; guess?: boolean; share?: number }): number | null {
  return at.share ?? progressShare(at.done ?? 0, at.total ?? 0, at.guess)
}

/** A share as a whole percentage, spaced and signed the reader's way. */
export function percent(share: number, lang: string): string {
  return new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 }).format(share)
}
