// No React and no api types, so the phone app can share it.

import { bytes } from './bytes.ts'
import { percent } from './progressShare.ts'

/**
 * One file in transfer, as rclone reports it on a `moving` frame; there are up
 * to `transfers` at once. `size` is -1 when the service does not report it.
 */
export interface Moving {
  path: string
  bytes: number
  size: number
  side?: string
}

/**
 * The files each run has in transfer, with one event of the stream taken in.
 * A run that starts or ends has none, and every other event returns the same
 * object, so a screen that keeps it draws nothing again for the counts.
 */
export function heardMoving(
  was: Record<string, Moving[]>,
  ev: { job: string; phase: string; moving?: Moving[] },
): Record<string, Moving[]> {
  // The engine omits an empty list (internal/daemon/runner.go).
  if (ev.phase === 'moving') return { ...was, [ev.job]: ev.moving ?? [] }
  if ((ev.phase !== 'started' && ev.phase !== 'finished') || !(ev.job in was)) return was
  const next = { ...was }
  delete next[ev.job]
  return next
}

/**
 * The files a running run's log shows in transfer, by path. A file the log
 * already names as copied is left out, since the frame that drops it can come
 * after the line.
 */
export function inTransfer(moving: readonly Moving[], lines: readonly { Kind: string; Path?: string }[]): Moving[] {
  const copied = new Set(lines.filter((l) => l.Kind === 'copy').map((l) => l.Path))
  return moving.filter((m) => !copied.has(m.path)).sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * How much of a file in transfer has arrived: its share beside its size, or
 * the bytes so far where the service does not say how big the file is.
 */
export function arrived(m: Moving, lang: string): string {
  return m.size > 0 ? `${percent(m.bytes / m.size, lang)} · ${bytes(m.size, lang)}` : bytes(m.bytes, lang)
}
