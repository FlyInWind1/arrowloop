// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Selector } from './Selector'

// jsdom has no ResizeObserver, which the strip uses to measure its room.
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

const options = [
  { value: 'sync', label: 'Copy only', hint: 'Nothing is ever removed.' },
  { value: 'mirror', label: 'Mirror', hint: 'The other side becomes an exact copy.' },
]

afterEach(cleanup)

describe('an option with its own explanation', () => {
  it('opens the explanation without choosing the option', () => {
    const onChange = vi.fn()
    render(<Selector scale="small" value="sync" options={options} onChange={onChange} label="Mode" />)
    const info = screen.getByLabelText('The other side becomes an exact copy.')
    fireEvent.click(info)
    fireEvent.keyDown(info, { key: 'Enter' })
    fireEvent.keyDown(info, { key: ' ' })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('still chooses the option from the rest of its segment', () => {
    const onChange = vi.fn()
    render(<Selector scale="small" value="sync" options={options} onChange={onChange} label="Mode" />)
    fireEvent.click(screen.getByText('Mirror'))
    expect(onChange).toHaveBeenCalledWith('mirror')
  })

  it("draws its (i) in the ink of the chosen segment's accent", () => {
    render(<Selector scale="small" value="sync" options={options} onChange={() => {}} label="Mode" />)
    const onAccent = (name: string) => screen.getByLabelText(name).closest('.glim-info-icon')!.classList.contains('glim-info-icon--on-accent')
    expect(onAccent('Nothing is ever removed.')).toBe(true)
    expect(onAccent('The other side becomes an exact copy.')).toBe(false)
  })
})

describe('a selector at the end of a settings row', () => {
  const three = [
    { value: 'both', label: 'Both ways' },
    { value: 'right', label: 'Only to the right' },
    { value: 'left', label: 'Only to the left' },
  ]
  const clientWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')!

  // jsdom lays nothing out, so the row's room and each segment's one-line
  // width are given here.
  function layout(room: number, segment: number) {
    Object.defineProperty(Element.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return this.dataset.room ? Number(this.dataset.room) : 0
      },
    })
    const real = window.getComputedStyle
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
      const style = real(el, pseudo)
      if (!el.hasAttribute('data-segment')) return style
      return new Proxy(style, {
        get: (target, key) => {
          if (key === 'width') return `${segment}px`
          const value: unknown = Reflect.get(target, key)
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
    })
    render(
      <div data-room={room}>
        <Selector scale="small" hug value="both" options={three} onChange={() => {}} label="Direction" />
      </div>,
    )
  }

  afterEach(() => {
    vi.restoreAllMocks()
    Object.defineProperty(Element.prototype, 'clientWidth', clientWidth)
  })

  it('is as wide as its segments while they fit', () => {
    layout(500, 120)
    const strip = screen.getByRole('tablist').className.split(' ')
    expect(strip).toContain('w-fit')
    expect(strip).not.toContain('w-full')
    expect(screen.getByRole('tab', { name: 'Both ways' }).style.minWidth).not.toBe('120px')
  })

  it('wraps into even rows as wide as its widest segment once they do not fit', () => {
    layout(300, 120)
    const segment = screen.getByRole('tab', { name: 'Both ways' })
    expect(segment.style.minWidth).toBe('120px')
    // Two to a row, each half the row less one gap. The expected basis goes
    // through the same parser, since jsdom is free to rewrite a calc().
    const twoPerRow = document.createElement('div').style
    twoPerRow.flexBasis = 'calc(50% - 3.2px)'
    expect(segment.style.flexBasis).toBe(twoPerRow.flexBasis)
  })
})

describe('a selector that keeps to one row', () => {
  const four = ['project', 'own', 'instance', 'off'].map((value) => ({
    value,
    label: `${value} relay`,
    icon: <svg aria-hidden="true" />,
  }))
  const clientWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')!

  // jsdom lays nothing out, so each segment is 150 pixels with its label and
  // 44 with its glyph alone.
  function layout(room: number) {
    Object.defineProperty(Element.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return this.dataset.room ? Number(this.dataset.room) : 0
      },
    })
    const real = window.getComputedStyle
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
      const style = real(el, pseudo)
      if (!el.hasAttribute('data-segment')) return style
      const label = el.querySelector<HTMLElement>('.glim-tab-label')
      return new Proxy(style, {
        get: (target, key) => {
          if (key === 'width') return label?.style.display === 'none' ? '44px' : '150px'
          const value: unknown = Reflect.get(target, key)
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
    })
    render(
      <div data-room={room}>
        <Selector hug oneRow value="instance" options={four} onChange={() => {}} label="Relay" />
      </div>,
    )
  }

  function shown(name: string) {
    const label = screen.getByRole('tab', { name }).querySelector('.glim-tab-label')!
    return !label.classList.contains('sr-only')
  }

  afterEach(() => {
    vi.restoreAllMocks()
    Object.defineProperty(Element.prototype, 'clientWidth', clientWidth)
  })

  it('hugs four equal segments while the row has room for them', () => {
    layout(1200)
    expect(screen.getByRole('tablist').className.split(' ')).toEqual(expect.arrayContaining(['w-fit', 'flex-nowrap']))
    expect(screen.getByRole('tab', { name: 'own relay' }).style.width).toBe('200px')
    expect(four.every((o) => shown(o.label))).toBe(true)
  })

  it('keeps the label of the chosen route and shows the others as glyphs on a narrow screen', () => {
    layout(300)
    expect(screen.getByRole('tablist').className).not.toContain('flex-wrap')
    expect(shown('instance relay')).toBe(true)
    expect(shown('own relay')).toBe(false)
    expect(screen.getByRole('tab', { name: 'own relay' }).dataset.tip).toBe('own relay')
  })

  it('shows every route as a glyph where even the chosen label does not fit', () => {
    layout(200)
    expect(four.some((o) => shown(o.label))).toBe(false)
  })
})

describe('the chosen segment', () => {
  it('takes the tint GlimStone draws for a selection, not a fill of its own', () => {
    render(<Selector scale="small" value="mirror" options={options} onChange={() => undefined} label="Mode" />)
    const chosen = screen.getByRole('tab', { selected: true })
    const track = screen.getByRole('tablist', { name: 'Mode' })
    expect(track.classList.contains('glim-sel')).toBe(true)
    expect(chosen.classList).toContain('glim-sel-seg')
    expect(chosen.classList).toContain('glim-active')
    expect(chosen.className).not.toMatch(/bg-accent|light-sheen|light-halo|text-accentContrast/)
  })
})
