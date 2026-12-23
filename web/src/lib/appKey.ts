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
