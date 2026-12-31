// @vitest-environment jsdom
import { noticeDismissed, restoreNotices, setNoticeDismissed } from '@glimstone/core'
import { setSystemAccent } from '@glimstone/core/appearance'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api, type OtherInstance } from '../../lib/api'
import { RAINBOW, rainbowState } from '../../lib/appearance'
import { LABEL_MODES } from '../../lib/controls'
import { LookPage, PRESET_HEXES, type LookProps } from './LookPage'

// jsdom cannot measure elements, which the selectors ask for.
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

function props(over: Partial<LookProps> = {}): LookProps {
  return {
    theme: 'dark',
    onTheme: vi.fn(),
    shape: 'round',
    onShape: vi.fn(),
    accent: PRESET_HEXES[0]!,
    onAccent: vi.fn(),
    tone: undefined,
    onTone: vi.fn(),
    toneStrength: 'soft',
    onToneStrength: vi.fn(),
    light: 'edge',
    onLight: vi.fn(),
    glyphs: 'filled',
    onGlyphs: vi.fn(),
    layout: 'cards',
    onLayout: vi.fn(),
    rainbow: { ...rainbowState(), palette: [...RAINBOW] },
    onRainbow: vi.fn(),
    disco: false,
    onDisco: vi.fn(),
    motion: 'subtle',
    onMotion: vi.fn(),
    labels: { buttons: LABEL_MODES[1]!, sidebar: LABEL_MODES[1]!, tabs: LABEL_MODES[1]! },
    onLabels: vi.fn(),
    lang: 'en',
    onLang: vi.fn(),
    languages: [{ code: 'en', label: 'English', flag: 'gb' }],
    ...over,
  }
}

beforeEach(() => {
  document.documentElement.setAttribute('data-theme', 'dark')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
  document.documentElement.removeAttribute('data-oled')
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.removeAttribute('data-layout')
})

const glimLabels = () => [...document.querySelectorAll('[data-glim-label]')].map((el) => el.getAttribute('data-glim-label'))

describe('the accent row', () => {
  it('holds the eight presets and ends in the colour picker rather than a reset', () => {
    render(<LookPage {...props()} />)
    const row = document.querySelector('[data-new="system-accent"]') as HTMLElement
    expect(within(row).getAllByRole('radio')).toHaveLength(8)
    expect(within(row).getByRole('radio', { name: 'Sunflower' }).getAttribute('aria-checked')).toBe('true')
    const buttons = within(row).getAllByRole('button')
    expect(buttons[buttons.length - 1]!.getAttribute('aria-label')).toBe('Own colour')
    expect(within(row).queryByRole('button', { name: 'Back to the default' })).toBeNull()
  })

  it('chooses a preset with a click', () => {
    const onAccent = vi.fn()
    render(<LookPage {...props({ onAccent })} />)
    const row = screen.getByRole('radiogroup', { name: 'Accent color' })
    fireEvent.click(within(row).getByRole('radio', { name: 'Blue' }))
    expect(onAccent).toHaveBeenCalledWith('#1D99F3')
  })

  it('puts the device colour first behind the wand, and stores the word for it', () => {
    setSystemAccent('#1E9AF0')
    const onAccent = vi.fn()
    render(<LookPage {...props({ onAccent })} />)
    const row = screen.getByRole('radiogroup', { name: 'Accent color' })
    const radios = within(row).getAllByRole('radio')
    expect(radios).toHaveLength(9)
    expect(radios[0]!.getAttribute('aria-label')).toBe('System colour')
    fireEvent.click(radios[0]!)
    expect(onAccent).toHaveBeenCalledWith('system')
    act(() => setSystemAccent(undefined))
  })

  it('rests while the rainbow hands out the colours', () => {
    render(<LookPage {...props({ rainbow: { ...rainbowState(), on: true, palette: [...RAINBOW] } })} />)
    const row = document.querySelector('[data-new="system-accent"]') as HTMLElement
    expect(row.hasAttribute('inert')).toBe(true)
  })
})

// A browser has a zoom of its own, which the page leaves to it.
describe('the interface size', () => {
  it('is left out in a browser', () => {
    render(<LookPage {...props()} />)
    expect(screen.queryByRole('combobox', { name: 'Interface size' })).toBeNull()
  })
})

describe('the ground tone', () => {
  it('follows the accent until a colour is picked', () => {
    render(<LookPage {...props()} />)
    const row = screen.getByRole('radiogroup', { name: 'Ground tone' })
    const radios = within(row).getAllByRole('radio')
    expect(radios).toHaveLength(9)
    expect(radios[0]!.getAttribute('aria-label')).toBe('Like the accent')
    expect(radios[0]!.getAttribute('aria-checked')).toBe('true')
  })

  it('hands a picked tone on, and none once it follows the accent again', () => {
    const onTone = vi.fn()
    render(<LookPage {...props({ tone: '#1D99F3', onTone })} />)
    const row = screen.getByRole('radiogroup', { name: 'Ground tone' })
    expect(within(row).getByRole('radio', { name: 'Blue' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(within(row).getByRole('radio', { name: 'Green' }))
    expect(onTone).toHaveBeenLastCalledWith('#6FDC8C')
    fireEvent.click(within(row).getByRole('radio', { name: 'Like the accent' }))
    expect(onTone).toHaveBeenLastCalledWith(undefined)
  })

  it('keeps its colours in the colours card, right under the accent', () => {
    render(<LookPage {...props()} />)
    const card = (el: HTMLElement) => el.closest('[data-glim="Card"]')
    const tone = screen.getByRole('radiogroup', { name: 'Ground tone' })
    expect(card(tone)).toBe(card(screen.getByRole('radiogroup', { name: 'Accent color' })))
    const labels = glimLabels()
    expect(labels.lastIndexOf('Ground tone')).toBe(labels.indexOf('Accent color') + 1)
  })

  it('sets its strength in the first card, beside the design it tints', () => {
    render(<LookPage {...props()} />)
    const card = (el: HTMLElement) => el.closest('[data-glim="Card"]')
    const strength = screen.getByRole('tablist', { name: 'Strength' })
    expect(card(strength)).toBe(card(screen.getByRole('tablist', { name: 'Design' })))
  })

  it('stays in reach while the rainbow is on', () => {
    render(<LookPage {...props({ rainbow: { ...rainbowState(), on: true, palette: [...RAINBOW] } })} />)
    const row = document.querySelector('[data-new="ground-tone"]') as HTMLElement
    expect(row.closest('[inert]')).toBeNull()
  })

  it('offers neutral, soft and strong beside the row, soft until changed', () => {
    const onToneStrength = vi.fn()
    render(<LookPage {...props({ onToneStrength })} />)
    const strip = screen.getByRole('tablist', { name: 'Strength' })
    expect([...strip.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).toEqual(['Neutral', 'Soft', 'Strong'])
    expect(within(strip).getByRole('tab', { name: 'Soft' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(within(strip).getByRole('tab', { name: 'Strong' }))
    expect(onToneStrength).toHaveBeenCalledWith('strong')
  })
})

describe('the light', () => {
  it('offers off, edge and glow', () => {
    render(<LookPage {...props()} />)
    const strip = screen.getByRole('tablist', { name: 'Lighting' })
    expect([...strip.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).toEqual(['Off', 'Edge', 'Glow'])
  })

  it('finds the stone after five more clicks on a chosen glow', () => {
    const onLight = vi.fn()
    render(<LookPage {...props({ light: 'glow', onLight })} />)
    const glow = screen.getByRole('tab', { name: 'Glow' })
    for (let i = 0; i < 4; i++) fireEvent.click(glow)
    expect(onLight).not.toHaveBeenCalledWith('stone')
    fireEvent.click(glow)
    expect(onLight).toHaveBeenLastCalledWith('stone')
    expect(screen.getByRole('tab', { name: 'Stone' })).toBeTruthy()
  })
})

describe('the icons', () => {
  it('switch between filled and line drawings', () => {
    const onGlyphs = vi.fn()
    render(<LookPage {...props({ onGlyphs })} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Line' }))
    expect(onGlyphs).toHaveBeenCalledWith('line')
  })
})

describe('the layout', () => {
  it('stands right after the icons, with cards and without', () => {
    render(<LookPage {...props()} />)
    const labels = glimLabels()
    expect(labels.indexOf('Layout')).toBe(labels.indexOf('Icons') + 1)
    const strip = screen.getByRole('tablist', { name: 'Layout' })
    expect([...strip.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).toEqual(['With cards', 'Without cards'])
    expect(screen.getByRole('tab', { name: 'With cards' }).getAttribute('aria-selected')).toBe('true')
  })

  it('hands the choice on', () => {
    const onLayout = vi.fn()
    render(<LookPage {...props({ onLayout })} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Without cards' }))
    expect(onLayout).toHaveBeenCalledWith('flat')
  })
})

describe('the tile order', () => {
  const pages = [{ id: 'general' }, { id: 'look' }, { id: 'info' }]

  it('offers no reset while the tiles stand in the app order', () => {
    localStorage.setItem('arrowloop.settingsOrder', JSON.stringify(['general', 'look', 'info']))
    render(<LookPage {...props()} pages={pages} />)
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull()
  })

  it('puts a moved order back and then leaves the reset out', () => {
    localStorage.setItem('arrowloop.settingsOrder', JSON.stringify(['info', 'general', 'look']))
    render(<LookPage {...props()} pages={pages} />)
    const labels = [...document.querySelectorAll('[data-glim-label]')].map((el) => el.getAttribute('data-glim-label'))
    expect(labels.indexOf('Tile order')).toBe(labels.indexOf('Layout') + 1)
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(localStorage.getItem('arrowloop.settingsOrder')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull()
  })
})

describe('the unit speeds are shown in', () => {
  it('stands right under the language and is kept in this browser', () => {
    render(<LookPage {...props()} />)
    const rows = [...document.querySelectorAll('.glim-field-row-label')].map((el) => el.textContent)
    expect(rows.indexOf('Show speeds in')).toBe(rows.indexOf('Language') + 1)
    fireEvent.click(screen.getByRole('radio', { name: 'Mbit/s' }))
    expect(localStorage.getItem('arrowloop.speedUnit')).toBe('bits')
    expect(screen.getByRole('radio', { name: 'Mbit/s' }).getAttribute('aria-checked')).toBe('true')
  })
})

describe('the OLED switch', () => {
  it('stands right under Design', () => {
    render(<LookPage {...props()} />)
    const labels = [...document.querySelectorAll('[data-glim-label]')].map((el) => el.getAttribute('data-glim-label'))
    expect(labels.indexOf('OLED')).toBe(labels.indexOf('Design') + 1)
  })

  it('puts the page on black and keeps that on this device only', () => {
    render(<LookPage {...props()} />)
    fireEvent.click(screen.getByRole('switch', { name: 'OLED' }))
    expect(document.documentElement.hasAttribute('data-oled')).toBe(true)
    expect(localStorage.getItem('glim-oled')).toBe('1')

    fireEvent.click(screen.getByRole('switch', { name: 'OLED' }))
    expect(document.documentElement.hasAttribute('data-oled')).toBe(false)
    expect(localStorage.getItem('glim-oled')).toBeNull()
  })

  it('starts from what this device chose', () => {
    localStorage.setItem('glim-oled', '1')
    render(<LookPage {...props()} />)
    expect(screen.getByRole('switch', { name: 'OLED' }).getAttribute('aria-checked')).toBe('true')
  })

  it('stays in reach but steps back while the light look shows', async () => {
    render(<LookPage {...props()} />)
    const name = () => document.querySelector('[data-glim-label="OLED"]') as HTMLElement
    expect(name().querySelector('.text-off')).toBeNull()

    await act(async () => {
      document.documentElement.setAttribute('data-theme', 'light')
      await Promise.resolve()
    })
    expect(name().querySelector('.text-off')).not.toBeNull()
    expect((screen.getByRole('switch', { name: 'OLED' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('refuses while Light is chosen, keeps its state and says why', () => {
    localStorage.setItem('glim-oled', '1')
    render(<LookPage {...props({ theme: 'light' })} />)
    const oled = screen.getByRole('switch', { name: 'OLED' })
    expect(oled.getAttribute('aria-disabled')).toBe('true')

    fireEvent.click(oled)
    expect(oled.getAttribute('aria-checked')).toBe('true')
    expect(localStorage.getItem('glim-oled')).toBe('1')
    const reason = document.getElementById(oled.getAttribute('aria-describedby')!)
    expect(reason?.textContent).toBe('Only with Dark or System. Light is chosen above.')
  })

  it('flips under System, where the device may turn dark', () => {
    render(<LookPage {...props({ theme: 'system' })} />)
    const oled = screen.getByRole('switch', { name: 'OLED' })
    expect(oled.hasAttribute('aria-disabled')).toBe(false)
    fireEvent.click(oled)
    expect(oled.getAttribute('aria-checked')).toBe('true')
  })
})

describe('the job list choice', () => {
  it('stands on the Look card right after Motion', () => {
    render(<LookPage {...props()} />)
    const labels = [...document.querySelectorAll('[data-glim-label]')].map((el) => el.getAttribute('data-glim-label'))
    expect(labels.indexOf('Job list')).toBe(labels.indexOf('Motion') + 1)
  })

  it('shows cards with cards until something else is chosen', () => {
    render(<LookPage {...props()} />)
    expect(screen.getByRole('tab', { name: 'Detailed' }).getAttribute('aria-selected')).toBe('true')
  })

  it('shows the compact rows without cards until something else is chosen', () => {
    document.documentElement.setAttribute('data-layout', 'flat')
    render(<LookPage {...props({ layout: 'flat' })} />)
    expect(screen.getByRole('tab', { name: 'Compact' }).getAttribute('aria-selected')).toBe('true')
    expect(localStorage.getItem('arrowloop.jobView')).toBeNull()
  })

  it('keeps cards chosen by hand when the layout goes without cards', () => {
    localStorage.setItem('arrowloop.jobView', '"cards"')
    document.documentElement.setAttribute('data-layout', 'flat')
    render(<LookPage {...props({ layout: 'flat' })} />)
    expect(screen.getByRole('tab', { name: 'Detailed' }).getAttribute('aria-selected')).toBe('true')
  })

  it('follows the layout from a view the earlier versions kept without anybody choosing it', () => {
    localStorage.setItem('arrowloop.jobs.view', '"cards"')
    document.documentElement.setAttribute('data-layout', 'flat')
    render(<LookPage {...props({ layout: 'flat' })} />)
    expect(screen.getByRole('tab', { name: 'Compact' }).getAttribute('aria-selected')).toBe('true')
  })

  it('keeps the compact rows an earlier version was set to', () => {
    localStorage.setItem('arrowloop.jobs.view', '"compact"')
    render(<LookPage {...props()} />)
    expect(screen.getByRole('tab', { name: 'Compact' }).getAttribute('aria-selected')).toBe('true')
  })

  it('switches the job list to Compact and keeps that in this browser, where the Jobs page reads it', () => {
    render(<LookPage {...props()} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Compact' }))
    expect(screen.getByRole('tab', { name: 'Compact' }).getAttribute('aria-selected')).toBe('true')
    expect(localStorage.getItem('arrowloop.jobView')).toBe('"compact"')

    fireEvent.click(screen.getByRole('tab', { name: 'Detailed' }))
    expect(localStorage.getItem('arrowloop.jobView')).toBe('"cards"')
  })

  it('offers the list by instance once another instance is connected', async () => {
    const cellar: OtherInstance = { id: 'c'.repeat(40), name: 'Cellar', deployment: 'container', state: 'ok', jobs: [] }
    vi.spyOn(api, 'instances').mockResolvedValue([cellar])
    render(<LookPage {...props()} />)
    fireEvent.click(await screen.findByRole('tab', { name: 'By instance' }))
    expect(localStorage.getItem('arrowloop.jobView')).toBe('"list"')
  })

  it('leaves the list by instance out while no other instance is connected, and shows what the layout brings in its place', async () => {
    localStorage.setItem('arrowloop.jobView', '"list"')
    const away = vi.spyOn(api, 'instances').mockResolvedValue([{ id: 'c'.repeat(40), name: 'Cellar', deployment: 'container', state: 'away' }])
    render(<LookPage {...props()} />)
    await waitFor(() => expect(away).toHaveBeenCalled())
    expect(screen.queryByRole('tab', { name: 'By instance' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'Detailed' }).getAttribute('aria-selected')).toBe('true')
  })

  it('starts from a choice this browser made before', () => {
    localStorage.setItem('arrowloop.jobView', '"compact"')
    render(<LookPage {...props()} />)
    expect(screen.getByRole('tab', { name: 'Compact' }).getAttribute('aria-selected')).toBe('true')
  })
})

describe('hidden notices', () => {
  afterEach(() => {
    restoreNotices()
    localStorage.clear()
  })

  it('shows closed notices again and has nothing to do while none is closed', () => {
    render(<LookPage {...props()} />)
    const show = screen.getByRole('button', { name: 'Show again' }) as HTMLButtonElement
    expect(show.disabled).toBe(true)

    act(() => setNoticeDismissed('paired-no-files', true))
    expect(show.disabled).toBe(false)
    fireEvent.click(show)
    expect(noticeDismissed('paired-no-files')).toBe(false)
    expect(show.disabled).toBe(true)
  })
})

describe('the sign-in screen', () => {
  it('is picked by its picture and kept in this browser', () => {
    render(<LookPage {...props()} />)
    const group = within(screen.getByRole('radiogroup', { name: 'Sign-in screen' }))
    expect(group.getByRole('radio', { name: 'Particles' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(group.getByRole('radio', { name: 'Paper cut' }))
    expect(localStorage.getItem('arrowloop.signInScene')).toBe('paper')
    expect(group.getByRole('radio', { name: 'Paper cut' }).getAttribute('aria-checked')).toBe('true')
  })
})
