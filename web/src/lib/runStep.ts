import type { TranslationKey } from './i18n.data'

/** The line for each step the engine counts. `delete` is an older engine's word for `trash`. */
const STEPS = new Map<string, TranslationKey>([
  ['record', 'progress.record'],
  ['copy', 'progress.copy'],
  ['move', 'progress.move'],
  ['trash', 'progress.trash'],
  ['delete', 'progress.trash'],
  ['conflict', 'progress.conflict'],
  ['mkdir', 'progress.mkdir'],
  ['rmdir', 'progress.rmdir'],
  ['vanished', 'progress.vanished'],
])

/**
 * What a run's count is counting once both sides are read, by the kind of the
 * step it last finished. While bytes are on their way a file is being copied,
 * whatever finished before it, unless a conflict or a move is sending its
 * winner over: both name the operation a person actually asked for.
 */
export function stepKey(kind: string | undefined, sending = false): TranslationKey {
  if (sending && kind !== 'conflict' && kind !== 'move') return 'progress.copy'
  return STEPS.get(kind ?? '') ?? 'progress.working'
}
