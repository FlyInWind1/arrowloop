// @vitest-environment jsdom
// The crypto window draws the chosen network's address as a QR code and every
// coin with its mark and lit colours, all from GlimStone.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { CRYPTO_MARKS } from '@glimstone/core/cryptoMarks'

import { CryptoDonate } from './CryptoDonate'
import { CRYPTO_COINS } from '../lib/donate'

afterEach(cleanup)

function qrPath(): string {
  return document.querySelector('svg.glim-give-qr path')?.getAttribute('d') ?? ''
}

describe('the crypto window', () => {
  it('shows a QR code for the chosen network and redraws it for the next', async () => {
    render(<CryptoDonate onClose={() => {}} />)
    const first = qrPath()
    expect(first).not.toBe('')

    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: 'ETH, Ethereum' }))
    })
    const eth = qrPath()
    expect(eth).not.toBe('')
    expect(eth).not.toBe(first)
  })

  it('gives every coin its mark, named by its ticker first', () => {
    render(<CryptoDonate onClose={() => {}} />)
    for (const c of CRYPTO_COINS) {
      const tile = screen.getByRole('option', { name: `${c.symbol}, ${c.name}` })
      expect(tile.querySelector('[data-glim="BrandMark"] svg'), c.id).not.toBeNull()
    }
  })

  it("lights every coin but the chosen one in GlimStone's colours for it", () => {
    render(<CryptoDonate onClose={() => {}} />)
    for (const c of CRYPTO_COINS.slice(1)) {
      const tile = screen.getByRole('option', { name: `${c.symbol}, ${c.name}` })
      const mark = CRYPTO_MARKS[c.id as keyof typeof CRYPTO_MARKS]
      expect(tile.style.getPropertyValue('--tile'), c.id).toBe(mark.tile)
      expect(tile.style.getPropertyValue('--tile-ink'), c.id).toBe(mark.ink)
    }
  })

  it('keeps the colour of the chosen coin', async () => {
    render(<CryptoDonate onClose={() => {}} />)
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: 'USDT, Tether' }))
    })
    const tile = screen.getByRole('option', { name: 'USDT, Tether' })
    expect(tile.classList.contains('glim-give-coin--own')).toBe(true)
    expect(tile.style.getPropertyValue('--tile')).toBe(CRYPTO_MARKS.usdt.tile)
  })

  it('heads the window with the chosen coin in its own colour', async () => {
    render(<CryptoDonate onClose={() => {}} />)
    const band = () => document.querySelector<HTMLElement>('.glim-window-logo')!.style.getPropertyValue('--tile')
    expect(band()).toBe(CRYPTO_MARKS.btc.tile)

    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: 'USDT, Tether' }))
    })
    expect(band()).toBe(CRYPTO_MARKS.usdt.tile)
  })
})
