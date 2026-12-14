// @vitest-environment jsdom
// @vitest-environment-options { "url": "http://wails.localhost/" }
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { followZoom, interfaceZoom, resizeFromEdges, stepZoom, ZOOM_STEPS } from './desk'

type Host = { _wails?: { dispatchWailsEvent?: (ev: { name: string; data: unknown }) => void } }

let sent: number[] = []
let stop = () => {}

beforeEach(() => {
  sent = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (String(input).endsWith('/api/window/zoom')) {
      const { zoom } = JSON.parse(String(init?.body)) as { zoom: number }
      sent.push(zoom)
      return Response.json({ zoom })
    }
    return Response.json({ zoom: 1 })
  })
  stop = followZoom()
})

afterEach(async () => {
  stop()
  // Back to the interface's own size for the next test.
  ;(window as unknown as Host)._wails?.dispatchWailsEvent?.({ name: 'arrowloop:zoom', data: 1 })
  vi.restoreAllMocks()
})

const press = (key: string, ctrl = true) => window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: ctrl, cancelable: true }))
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('the size of the desktop interface', () => {
  it('has the steps the desktop app keeps', () => {
    const go = readFileSync(join(import.meta.dirname, '../../../internal/deskset/zoom.go'), 'utf8')
    const list = /ZoomSteps = \[\]float64\{([^}]*)\}/.exec(go)![1]!
    expect(list.split(',').map(Number)).toEqual([...ZOOM_STEPS])
  })

  it('steps like a browser and stops at either end', () => {
    expect(stepZoom(1, 1)).toBe(1.1)
    expect(stepZoom(1, -1)).toBe(0.9)
    expect(stepZoom(1.3, 1)).toBe(1.5)
    expect(stepZoom(3, 1)).toBe(3)
    expect(stepZoom(0.5, -1)).toBe(0.5)
  })

  it('keeps a quick second step while the answer to the first is still on its way', async () => {
    const answers: (() => void)[] = []
    vi.mocked(fetch).mockImplementation(async (_input, init) => {
      const { zoom } = JSON.parse(String(init?.body)) as { zoom: number }
      await new Promise<void>((resolve) => answers.push(resolve))
      return Response.json({ zoom })
    })
    press('+')
    press('+')
    expect(interfaceZoom()).toBe(1.25)
    answers[0]!()
    await settled()
    expect(interfaceZoom()).toBe(1.25)
    answers[1]!()
    await settled()
    expect(interfaceZoom()).toBe(1.25)
  })

  it('grows with Ctrl and Plus, also on the key that types an equals sign', async () => {
    press('+')
    await settled()
    press('=')
    await settled()
    expect(sent).toEqual([1.1, 1.25])
    expect(interfaceZoom()).toBe(1.25)
  })

  it('shrinks with Ctrl and Minus and comes back with Ctrl and 0', async () => {
    press('-')
    await settled()
    press('-')
    await settled()
    press('0')
    await settled()
    expect(sent).toEqual([0.9, 0.8, 1])
  })

  it('leaves the keys alone without Ctrl', async () => {
    press('+', false)
    await settled()
    expect(sent).toEqual([])
  })

  it('follows Ctrl and the mouse wheel, a notch at a time', async () => {
    const up = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, cancelable: true })
    window.dispatchEvent(up)
    await settled()
    expect(up.defaultPrevented).toBe(true)
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }))
    await settled()
    expect(sent).toEqual([1.1])
  })

  it('shows a size the app set some other way', () => {
    ;(window as unknown as Host)._wails?.dispatchWailsEvent?.({ name: 'arrowloop:zoom', data: 1.75 })
    expect(interfaceZoom()).toBe(1.75)
  })

  // The page measures in its own pixels, which zooming makes larger or smaller on screen.
  it('keeps the edge that resizes the window as wide on screen', () => {
    ;(window as unknown as Host)._wails?.dispatchWailsEvent?.({ name: 'arrowloop:zoom', data: 2 })
    const unhook = resizeFromEdges()
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: window.innerWidth - 4, clientY: 300 }))
    expect(document.body.style.cursor).toBe('')
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: window.innerWidth - 2, clientY: 300 }))
    expect(document.body.style.cursor).toBe('ew-resize')
    unhook()
  })
})
