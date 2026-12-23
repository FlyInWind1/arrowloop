import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

// GlimStone's layout without cards takes the surface off every .glim-card and
// .glim-panel. A card that paints the surface itself would stay a card there,
// so a card on the page takes its surface from .glim-card.

const here = dirname(fileURLToPath(import.meta.url))
const src = join(here, '..')

/** The surface a card stands on, as the Tailwind class that paints it. */
const SURFACE = /(?:^|[\s'"`])bg-(?:stone|carbon)-surface(?=[\s'"`]|$)/

/**
 * What floats over the page keeps its surface in both layouts: a window, the
 * column filter and the search of a list, a menu and the settings search's
 * results.
 */
const FLOATING = ['components/Dialog.tsx', 'components/ListHead.tsx', 'components/Menu.tsx', 'pages/settings/SettingsSearch.tsx']

/** A release in What's new stays a filled card in both layouts. */
const FILLED = ['pages/settings/WhatsNew.tsx']

function sourceFiles(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path))
    else if (entry.endsWith('.tsx') && !entry.includes('.test.')) found.push(path)
  }
  return found
}

describe('a card on the page', () => {
  it('takes its surface from glim-card, so the layout without cards can take it away', () => {
    const files = sourceFiles(src)
    expect(files.length).toBeGreaterThan(20)
    const hits = files
      .map((path) => path.slice(src.length + 1).replaceAll('\\', '/'))
      .filter((rel) => ![...FLOATING, ...FILLED].includes(rel))
      .filter((rel) => readFileSync(join(src, rel), 'utf8').split('\n').some((line) => SURFACE.test(line)))
    expect(hits).toEqual([])
  })
})
