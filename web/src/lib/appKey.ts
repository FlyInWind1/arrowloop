/** How the install's key is kept, as GET /api/key answers (internal/web/appkey.go). */
export interface AppKey {
  /** A password encrypts everything ArrowLoop keeps. */
  sealed: boolean
  /** The key lies in the settings folder in clear. */
  readable: boolean
  /** How many recovery codes are left. */
  codes: number
  /** The app has no sign-in, so its password is set here. */
  ownPassword: boolean
}

/**
 * What the encryption card says about the key. A password from before the
 * encryption locks nothing until somebody signs in with it.
 */
export function keyBand(key: AppKey, passwordSet: boolean) {
  if (!key.sealed) return { warn: true, title: 'key.off', line: passwordSet ? 'key.signInLine' : 'key.offLine' } as const
  if (key.readable) return { warn: true, title: 'key.readable', line: 'key.readableLine' } as const
  return { warn: false, title: 'key.on', line: 'key.onLine' } as const
}
