// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LongList } from './LongList'

const rows = Array.from({ length: 1000 }, (_, i) => `row ${i}`)
const drawn = () => screen.getAllByRole('listitem').map((li) => li.textContent)
const line = (row: string) => (
  <li key={row}>
    <button>{row}</button>
  </li>
)

let near: (part: Element, isIntersecting: boolean, height?: number) => void
let root: Element | null | undefined
let frames: FrameRequestCallback[]

/** Lets the browser paint once. */
const frame = () => act(() => frames.splice(0).forEach((run) => run(0)))
const settle = () => {
  while (frames.length) frame()
}

beforeEach(() => {
  frames = []
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run))
  vi.stubGlobal('cancelAnimationFrame', (at: number) => delete frames[at - 1])
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(on: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        root = options?.root as Element | null | undefined
        near = (target, isIntersecting, height = 0) =>
          act(() => on([{ target, isIntersecting, boundingClientRect: { height } } as never], this as never))
      }
      observe() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function list() {
  const { container } = render(
    <main>
      <LongList items={rows} className="flex flex-col">
        {line}
      </LongList>
    </main>,
  )
  return [...container.querySelectorAll<HTMLElement>('[data-part-of-list]')]
}

describe('a long list', () => {
  it('draws only its first rows until somebody scrolls', () => {
    list()
    expect(drawn()).toEqual(rows.slice(0, 50))
  })

  it('draws the rows that come near the window of the page it scrolls in', () => {
    const parts = list()
    expect(root).toBe(document.querySelector('main'))
    near(parts[3], true)
    settle()
    expect(drawn()).toEqual([...rows.slice(0, 50), ...rows.slice(150, 200)])
  })

  it('draws those rows a few per frame and keeps their room until all are there', () => {
    const parts = list()
    near(parts[3], true)
    near(parts[3], false, 2345)
    near(parts[3], true)
    expect(drawn()).toEqual([...rows.slice(0, 50), ...rows.slice(150, 160)])
    expect(parts[3].style.minHeight).toBe('2345px')
    frame()
    expect(drawn()).toEqual([...rows.slice(0, 50), ...rows.slice(150, 170)])
    settle()
    expect(parts[3].style.minHeight).toBe('')
  })

  it('leaves the height of the rows that went out of reach empty', () => {
    const parts = list()
    near(parts[3], true)
    near(parts[3], false, 2345)
    expect(drawn()).toEqual(rows.slice(0, 50))
    expect(parts[3].style.height).toBe('2345px')
  })

  it('keeps the rows that hold the focus', () => {
    const parts = list()
    near(parts[3], true)
    settle()
    screen.getByRole('button', { name: 'row 160' }).focus()
    near(parts[3], false, 2345)
    expect(document.activeElement?.textContent).toBe('row 160')
  })
})
