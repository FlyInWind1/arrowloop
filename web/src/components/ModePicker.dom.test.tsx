// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Direction, Mode } from '../lib/api'
import { en } from '../lib/i18n.data'
import { ModePicker } from './ModePicker'

afterEach(cleanup)

function picker(direction: Direction, mode: Mode = 'sync') {
  const onChange = vi.fn()
  render(<ModePicker direction={direction} mode={mode} onChange={onChange} />)
  return onChange
}

const ALL = ['both', 'sync', 'once', 'mirror', 'move'] as const
const tile = (name: string) => screen.getByRole('radio', { name })
const chosen = () => screen.getAllByRole('radio').filter((el) => el.getAttribute('aria-checked') === 'true').map((el) => el.textContent)

describe('what a run does', () => {
  it('offers both ways and every one-way mode, with one of them chosen', () => {
    picker('both')
    expect(screen.getAllByRole('radio').map((el) => el.textContent)).toEqual(['Both ways', 'Copy only', 'Copy once', 'Mirror', 'Move'])
    expect(chosen()).toEqual(['Both ways'])
  })

  it('sends a job that ran both ways to the right once it takes a one-way mode', () => {
    const onChange = picker('both')
    fireEvent.click(tile('Mirror'))
    expect(onChange).toHaveBeenCalledWith('leftToRight', 'mirror')
  })

  it('keeps the direction of a one-way job', () => {
    const onChange = picker('rightToLeft', 'move')
    expect(chosen()).toEqual(['Move'])
    fireEvent.click(tile('Copy once'))
    expect(onChange).toHaveBeenCalledWith('rightToLeft', 'once')
  })

  it('explains the chosen mode, whatever the pointer is over', () => {
    picker('leftToRight', 'sync')
    const told = () => ALL.filter((m) => !screen.getByText(en[`mode.${m}Text`]).classList.contains('invisible'))
    expect(told()).toEqual(['sync'])
    fireEvent.pointerEnter(tile('Mirror'))
    expect(told()).toEqual(['sync'])
  })

  it('goes back to both ways', () => {
    const onChange = picker('leftToRight', 'mirror')
    fireEvent.click(tile('Both ways'))
    expect(onChange).toHaveBeenCalledWith('both', 'sync')
  })

  it('walks through the tiles with the arrow keys, one of them in the tab order', () => {
    const onChange = picker('leftToRight', 'sync')
    expect(screen.getAllByRole('radio').filter((el) => el.tabIndex === 0)).toEqual([tile('Copy only')])
    tile('Copy only').focus()
    fireEvent.keyDown(tile('Copy only'), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(tile('Copy once'))
    expect(onChange).toHaveBeenLastCalledWith('leftToRight', 'once')
    fireEvent.keyDown(tile('Copy once'), { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(tile('Copy only'))
  })
})
