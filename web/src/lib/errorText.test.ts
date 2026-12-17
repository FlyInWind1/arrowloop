import { describe, expect, it } from 'vitest'

import { ApiError } from './api'
import { errorText } from './errorText'
import { de } from './i18n'

const t = (key: string, vars?: Record<string, string | number>) =>
  (de[key as keyof typeof de] ?? key).replace(/\{(\w+)\}/g, (all, name: string) => String(vars?.[name] ?? all))

describe('what a failed call tells the reader', () => {
  it('names the jobs that keep a target from being deleted', () => {
    const refused = new ApiError('jobs still use backup: photos', 409, 'target-in-use', { jobs: 'photos, music' })
    expect(errorText(t, refused)).toContain('photos, music')
    expect(errorText(t, refused)).not.toContain('jobs still use')
  })

  it("says in the reader's language that the phone found no backup, and where it looked", () => {
    const file = '/storage/emulated/0/Download/arrowloop-settings.json'
    // How React Native hands over a native module's refusal.
    const refused = Object.assign(new Error(`there is no file at ${file}`), { code: 'backup-missing', userInfo: { file } })
    expect(errorText(t, refused)).toContain(file)
    expect(errorText(t, refused)).not.toContain('there is no file')
  })

  it('says in the reader\'s language that Windows was refused the rights for always allow', () => {
    const refused = new ApiError('administrator rights for a shadow copy were declined', 409, 'shadow-declined')
    expect(errorText(t, refused)).toBe(de['window.shadowDeclined'])
  })

  it("says in the reader's language that the desktop offers no way to start with the system", () => {
    const refused = new ApiError(
      'this desktop offers no way to change whether ArrowLoop starts with the session: read-only file system',
      500,
      'autostart-unavailable',
    )
    expect(errorText(t, refused)).toBe(de['window.autostartUnavailable'])
  })

  it('passes any other error on as the server wrote it', () => {
    expect(errorText(t, new ApiError('no remote called "home"', 404))).toBe('no remote called "home"')
  })
})
