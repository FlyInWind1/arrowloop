// The handbook and the privacy policy, which the About cards link to.

import { REPO } from './donate'

/** The handbook, built from docs/ and published with the site. */
export const MANUAL = 'https://junkerderprovinz.github.io/arrowloop/'

/** A page of the handbook, in German for a German interface and in English for every other. */
export const manualPage = (lang: string, path = '') => `${MANUAL}${lang === 'de' ? 'de/' : ''}${path}`

/** The handbook's section on patterns, with every rule. */
export const PATTERNS_PAGE = 'jobs/files/#patterns'

/** What ArrowLoop keeps, what leaves the device and what each Android permission is for. */
export const PRIVACY = `${REPO}/blob/main/PRIVACY.md`
