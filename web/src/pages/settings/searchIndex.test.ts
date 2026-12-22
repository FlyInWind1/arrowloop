import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { en, type TranslationKey } from '../../lib/i18n'
import type { TileId } from '../../lib/routes'
import { SETTINGS_INDEX } from './searchIndex'
import { buildItems, search } from './SettingsSearch'
import { settingsTiles } from './tiles'

const t = (k: TranslationKey) => en[k]

/** The file that draws each tile's own cards. */
const PAGES: Partial<Record<TileId, string>> = {
  general: 'GeneralPage.tsx',
  look: 'LookPage.tsx',
  sync: 'SyncPage.tsx',
  safety: 'SafetyPage.tsx',
  notifications: 'NotificationsPage.tsx',
  integrations: 'IntegrationsPage.tsx',
  instances: 'InstancesTile.tsx',
  info: 'InfoPage.tsx',
}

describe('the settings search', () => {
  it('knows every card a tile draws', () => {
    for (const [tile, file] of Object.entries(PAGES)) {
      const text = readFileSync(new URL(file, import.meta.url), 'utf8')
      const drawn = [...text.matchAll(/<(?:Card|BackupCard)\b[^>]*?title=\{t\('([^']+)'\)\}/g)].map((m) => m[1])
      const known = SETTINGS_INDEX[tile as TileId].map((c) => c.title)
      expect(drawn.filter((k) => !known.includes(k as TranslationKey)), tile).toEqual([])
    }
  })

  it('finds a page by the name it carried before', () => {
    const [first] = search(buildItems(t, settingsTiles(true)), 'engine')
    expect(first?.item).toMatchObject({ tile: 'sync', former: true })
  })

  it('finds the Apps tile by the name App it carried before', () => {
    const hits = search(buildItems(t, settingsTiles(true)), 'App')
    expect(hits.some((h) => h.item.tile === 'apps' && h.item.former)).toBe(true)
  })

  it('finds a card by the title it carried before and leads to it', () => {
    const [first] = search(buildItems(t, settingsTiles(true)), 'back up your settings')
    expect(first?.item).toMatchObject({ tile: 'general', former: true, cardName: 'Automatic backups' })
  })

  it('finds the shared lists under the name they carried as exclude lists', () => {
    const [first] = search(buildItems(t, settingsTiles(true)), 'shared exclude lists')
    expect(first?.item).toMatchObject({ tile: 'sync', former: true, cardName: 'Shared lists' })
  })

  it('finds a setting by a word that only its explanation holds', () => {
    const hits = search(buildItems(t, settingsTiles(true)), 'relative name')
    expect(hits[0]).toMatchObject({ inHint: true, item: { name: 'Run log file', tile: 'general' } })
  })

  it('finds the VPN under Integrations', () => {
    const [first] = search(buildItems(t, settingsTiles(true, true, true)), 'WireGuard')
    expect(first?.item).toMatchObject({ tile: 'integrations', name: 'VPN' })
  })

  it('finds the fortress under Pairing and the shared folders under Targets', () => {
    const items = buildItems(t, settingsTiles(true, true, false))
    expect(search(items, 'fortress')[0]?.item).toMatchObject({ tile: 'pairing', name: 'Fortress' })
    expect(search(items, 'shared folders')[0]?.item).toMatchObject({ tile: 'targets', name: 'Shared folders' })
  })

  it('leaves out the tiles this build does not offer', () => {
    const tiles = new Set(buildItems(t, settingsTiles(false)).map((i) => i.tile))
    expect(tiles.has('security')).toBe(false)
  })
})
