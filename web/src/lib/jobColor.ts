import type { CSSProperties } from 'react'

import { hueVars } from './appearance'
import { contrastOn } from './contrast'
import { hueOf, ownColor } from './jobGroups'
import { glyphCss, inkCss } from './oklab'

/**
 * The hue variables for the colour of a job or a group, or undefined for
 * none. A colour somebody mixed gets the same set as a palette position, so
 * every rule written for a row's hue works with it unchanged.
 */
export function chosenColor(color: string | undefined): CSSProperties | undefined {
  const at = hueOf(color)
  if (at !== undefined) return hueVars(at) as CSSProperties
  const hex = ownColor(color)
  if (!hex) return undefined
  return {
    '--item-hue': hex,
    '--item-hue-ink': contrastOn(hex),
    '--item-hue-soft': `color-mix(in srgb, ${hex} 22%, transparent)`,
    '--item-hue-wash': `color-mix(in srgb, ${hex} 16%, transparent)`,
    '--item-hue-badge': `color-mix(in srgb, ${hex} 50%, transparent)`,
    '--item-hue-glyph': glyphCss(hex),
    '--item-hue-ring': inkCss(hex),
    '--item-hue-raised': hex,
  } as CSSProperties
}
