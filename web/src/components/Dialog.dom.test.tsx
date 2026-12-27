// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { storageKey } from '../lib/storage'
import { Dialog } from './Dialog'
import { Choice } from './Field'

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'index.css'), 'utf8')

afterEach(cleanup)

function open(onClose = () => undefined) {
  render(
    <>
      <button type="button">Behind</button>
      <Dialog title="Edit" onClose={onClose}>
        <input aria-label="Name" />
        <button type="button" disabled>
          Off
        </button>
        <div inert>
          <button type="button">Locked</button>
        </div>
      </Dialog>
    </>,
  )
}

const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey })

describe('a window', () => {
  it('takes Tab from its last control back round to its first', () => {
    open()
    const close = screen.getByRole('button', { name: 'Close' })
    close.focus()
    tab()
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }))
  })

  it('takes Shift+Tab from its first control round to its last, past disabled and inert ones', () => {
    open()
    screen.getByRole('textbox', { name: 'Name' }).focus()
    tab(true)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }))
  })

  it('pulls a focus that got out back in', () => {
    open()
    screen.getByRole('button', { name: 'Behind', hidden: true }).focus()
    tab()
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }))
  })

  it('closes on Escape and hands the focus back to its opener', () => {
    const behind = document.createElement('button')
    document.body.append(behind)
    behind.focus()
    const onClose = vi.fn()
    const { unmount } = render(
      <Dialog title="Edit" onClose={onClose}>
        <p>Body</p>
      </Dialog>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
    unmount()
    expect(document.activeElement).toBe(behind)
    behind.remove()
  })

  it('leaves Escape to a colour picker opened from inside it', () => {
    const onClose = vi.fn()
    render(
      <Dialog title="Edit" onClose={onClose}>
        <p>Body</p>
      </Dialog>,
    )
    const picker = document.createElement('div')
    picker.className = 'glim-picker-popover'
    document.body.append(picker)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    picker.remove()
  })
})

describe('a window without a heading', () => {
  it('keeps its title as the name screen readers read', () => {
    render(
      <Dialog title="Edit Photos" heading="none" onClose={() => undefined}>
        <p>Body</p>
      </Dialog>,
    )
    expect(screen.getByRole('dialog', { name: 'Edit Photos' })).toBeTruthy()
    expect(screen.queryByText('Edit Photos')).toBeNull()
  })
})

describe('a window that can be resized', () => {
  afterEach(() => localStorage.clear())

  it('opens at the size it was last dragged to', () => {
    localStorage.setItem(storageKey('dialog-run'), JSON.stringify({ w: 900, h: 640 }))
    render(
      <Dialog title="Run" sizeKey="run" onClose={() => undefined}>
        <p>Lines</p>
      </Dialog>,
    )
    const card = screen.getByRole('dialog', { name: 'Run' })
    expect(card.style.width).toBe('900px')
    expect(card.style.height).toBe('640px')
  })

  it('keeps the size it is dragged to for the next window of its kind', () => {
    render(
      <Dialog title="Run" sizeKey="run" onClose={() => undefined}>
        <p>Lines</p>
      </Dialog>,
    )
    const card = screen.getByRole('dialog', { name: 'Run' })
    card.getBoundingClientRect = () => ({ width: 600, height: 400 }) as DOMRect
    const grip = screen.getByTestId('dialog-grip')
    fireEvent.pointerDown(grip, { clientX: 100, clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(grip, { clientX: 150, clientY: 130, pointerId: 1 })
    fireEvent.pointerUp(grip, { clientX: 150, clientY: 130, pointerId: 1 })
    expect(JSON.parse(localStorage.getItem(storageKey('dialog-run')) ?? 'null')).toEqual({ w: 700, h: 460 })
  })
})

describe('a window with a field', () => {
  it("opens the field's list above itself, though the list lands earlier in the page", () => {
    globalThis.ResizeObserver ??= class {
      observe() {}
      disconnect() {}
      unobserve() {}
    } as unknown as typeof ResizeObserver
    render(
      <Dialog title="Edit" onClose={() => undefined}>
        <Choice value="a" onChange={() => undefined} label="Group" options={[{ value: 'a', label: 'A' }]} />
      </Dialog>,
    )
    const list = document.querySelector('.glim-select-positioner')!
    const window = document.querySelector('.glim-modal-backdrop')!
    // Both stand on the same layer, where the later one in the page covers the other.
    expect(list.compareDocumentPosition(window) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(css).toMatch(/\.glim-select-positioner\s*\{\s*z-index:\s*var\(--z-menu\);?\s*\}/)
  })
})
