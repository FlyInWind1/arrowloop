// A megabyte is 1024 kilobytes, as rclone counts.
const KB_PER_MB = 1024

/**
 * Reads an rclone bandwidth limit in whole KB/s, zero for no limit. A
 * timetable, a limit split by direction or anything else a single number
 * cannot hold comes back as written.
 */
export function parseRate(text: string): { kb: number } | { timetable: string } {
  const s = text.trim()
  if (s === '' || s.toLowerCase() === 'off') return { kb: 0 }
  const m = /^(\d+(?:\.\d+)?)([kKmM]?)$/.exec(s)
  if (!m) return { timetable: s }
  const scale = m[2].toUpperCase() === 'M' ? KB_PER_MB : 1
  return { kb: Math.round(Number(m[1]) * scale) }
}

/** The limit as rclone reads it, empty for no limit since that is what the engine takes for none. */
export function formatRate(kb: number): string {
  if (kb <= 0) return ''
  return kb % KB_PER_MB === 0 ? `${kb / KB_PER_MB}M` : `${kb}k`
}
