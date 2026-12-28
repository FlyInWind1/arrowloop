// The key an SFTP server proves itself with. A test shows it before it signs
// in, and the person says whether the server is theirs.

/** The setting that names the key a target holds its server to (internal/remotes/hostkey.go). */
export const HOST_KEYS = 'host_keys'

/** A key a test read, with the server it read it from. */
export type ServerKey = { server: string; fingerprint: string; pin: string }

/** The SFTP server a form names. The key a test showed belongs to it and to no other. */
export const serverIn = (values: Record<string, string>) => `${(values.host ?? '').trim()}:${(values.port ?? '').trim() || '22'}`

type Saved = { key: string; value: string }[]

const settingsOf = (saved: Saved = []): Record<string, string> => Object.fromEntries(saved.map((s) => [s.key, s.value]))

/** `values` without a confirmed or saved key once they name another server than the one it came from. */
export function withoutStrangeKey(values: Record<string, string>, confirmed: ServerKey | null, saved?: Saved) {
  const was = settingsOf(saved)
  const pin = values[HOST_KEYS]
  const own = (confirmed && pin === confirmed.pin && confirmed.server) || (pin === was[HOST_KEYS] && serverIn(was))
  return pin && own && own !== serverIn(values) ? { ...values, [HOST_KEYS]: '' } : values
}

/**
 * Whether a save has to show the server's key first. A saved target that never
 * named one goes on as it is until its server is edited.
 */
export function keyUnconfirmed(backend: string, values: Record<string, string>, saved?: Saved) {
  if (backend !== 'sftp' || values[HOST_KEYS] || values.known_hosts_file || values.ssh) return false
  const was = settingsOf(saved)
  return !saved || !!was[HOST_KEYS] || serverIn(values) !== serverIn(was)
}
