// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'

import { LOGO_MARK, storedScene, storeScene } from './signInScene'

afterEach(() => localStorage.clear())

describe('the logo on the sign-in page', () => {
  it('lies in four sheets that hold every shape', () => {
    const root = new DOMParser().parseFromString(LOGO_MARK.svg, 'image/svg+xml')
    const sheets = [...root.querySelectorAll('[data-sheet]')].map((el) => el.getAttribute('data-sheet'))
    expect(sheets).toEqual(['0', '1', '2', '3'])
    expect([...root.querySelectorAll('path, polygon')].filter((shape) => !shape.closest('[data-sheet]'))).toEqual([])
  })
})

describe('the sign-in screen of this browser', () => {
  it('is the particles until another one is picked', () => {
    expect(storedScene()).toBe('grains')
    storeScene('glass')
    expect(storedScene()).toBe('glass')
  })
})
