// @vitest-environment jsdom
// @vitest-environment-options { "url": "http://wails.localhost/" }
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { RAINBOW, rainbowState } from '../../lib/appearance'
import { LABEL_MODES } from '../../lib/controls'
import { pick } from '../../testPick'
import { LookPage, PRESET_HEXES } from './LookPage'

globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver
window.matchMedia ??= ((media: string) => ({
  matches: false,
  media,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
})) as unknown as typeof window.matchMedia

const mode = LABEL_MODES[1]!

function Page() {
  return (
    <LookPage
      theme="dark"
      onTheme={vi.fn()}
      shape="round"
      onShape={vi.fn()}
      accent={PRESET_HEXES[0]!}
      onAccent={vi.fn()}
      tone={undefined}
      onTone={vi.fn()}
      toneStrength="soft"
      onToneStrength={vi.fn()}
      light="edge"
      onLight={vi.fn()}
      glyphs="filled"
      onGlyphs={vi.fn()}
      layout="cards"
      onLayout={vi.fn()}
      rainbow={{ ...rainbowState(), palette: [...RAINBOW] }}
      onRainbow={vi.fn()}
      disco={false}
      onDisco={vi.fn()}
      motion="subtle"
      onMotion={vi.fn()}
      labels={{ buttons: mode, sidebar: mode, tabs: mode, bottombar: mode }}
      onLabels={vi.fn()}
      lang="en"
      onLang={vi.fn()}
      languages={[{ code: 'en', label: 'English', flag: 'gb' }]}
    />
  )
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('the interface size in the desktop app', () => {
  it('offers the steps a browser zooms in, at the size the window has', () => {
    render(<Page />)
    const size = screen.getByRole('combobox', { name: 'Interface size' })
    expect(size.textContent).toContain('100%')
  })

  it('hands a size picked to the app', async () => {
    const fetched = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url) => Response.json(String(url).endsWith('/api/window/zoom') ? { zoom: 1.25 } : []))
    render(<Page />)
    await pick(document.body, 'Interface size', '125%')
    const [url, init] = fetched.mock.calls.find(([url]) => String(url).endsWith('/api/window/zoom'))!
    expect(String(url)).toMatch(/\/api\/window\/zoom$/)
    expect(init?.method).toBe('PUT')
    expect(JSON.parse(String(init?.body))).toEqual({ zoom: 1.25 })
    expect(screen.getByRole('combobox', { name: 'Interface size' }).textContent).toContain('125%')
  })
})
