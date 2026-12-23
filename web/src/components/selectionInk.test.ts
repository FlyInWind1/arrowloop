import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

// GlimStone rule 3: a chosen row, tile or segment is filled with the accent,
// its words and glyph in the fill's ink. A tint of the accent, or an accent
// ink on a quiet ground, would make the choice look switched off.

const here = dirname(fileURLToPath(import.meta.url))
const src = join(here, '..')

const TINT = /--accent-select(?![\w-])|--accent-select-|--select-share-|accentSelect(?:Shares|Inks)/

function sourceFiles(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path))
    else if (/\.(tsx?|css)$/.test(entry) && !entry.includes('.test.')) found.push(path)
  }
  return found
}

const read = (rel: string) => readFileSync(join(src, rel), 'utf8')

describe('a selection', () => {
  it('draws no tint of the accent anywhere', () => {
    const files = sourceFiles(src)
    expect(files.length).toBeGreaterThan(20)
    const hits = files.filter((path) => TINT.test(readFileSync(path, 'utf8'))).map((path) => path.slice(src.length + 1))
    expect(hits).toEqual([])
  })

  it('fills the choices ArrowLoop draws itself with the accent', () => {
    expect(read('index.css')).toMatch(/\.al-chosen \{\s*background-color: var\(--accent\);[\s\S]*?color: var\(--accent-contrast\);/)
    expect(read('components/Tiles.tsx')).toMatch(/'glim-active al-chosen'/)
  })
})
