import type { TranslationKey } from './i18n.data'

/** One pattern and what it matches, for the window beside the pattern boxes. */
export const PATTERN_EXAMPLES: { pattern: string; text: TranslationKey }[] = [
  { pattern: '/Photos/', text: 'patterns.topFolder' },
  { pattern: 'Photos/', text: 'patterns.anyFolder' },
  { pattern: '/Photos/*', text: 'patterns.folderFiles' },
  { pattern: '/Docs/**/*.pdf', text: 'patterns.deep' },
  { pattern: '/*', text: 'patterns.topFiles' },
  { pattern: '/notes.txt', text: 'patterns.topFile' },
  { pattern: '*.jpg', text: 'patterns.ending' },
  { pattern: 'photo-??.jpg', text: 'patterns.oneCharacter' },
]
