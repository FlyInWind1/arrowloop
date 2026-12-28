// @vitest-environment jsdom
// The donate windows open from the Info page, inside its scrolling column. A
// fixed backdrop that stayed in there would be placed against the column and
// slide off the top once the page is scrolled, so each one is drawn in the body.
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { CoffeeDonate } from './CoffeeDonate'
import { CryptoDonate } from './CryptoDonate'
import { PaypalDonate } from './PaypalDonate'

afterEach(cleanup)

function backdropParent(): Element | null | undefined {
  return document.querySelector('.glim-modal-backdrop')?.parentElement
}

describe('the donate windows', () => {
  it.each([
    ['crypto', <CryptoDonate onClose={() => {}} />],
    ['coffee', <CoffeeDonate onClose={() => {}} />],
    ['paypal', <PaypalDonate onClose={() => {}} />],
  ])('draws the %s window in the body, outside the page', (_, window) => {
    render(<div className="glim-settings">{window}</div>)
    expect(backdropParent()).toBe(document.body)
  })

  it('keeps the address of this install from the coffee page', () => {
    render(<CoffeeDonate onClose={() => {}} />)
    expect(document.querySelector('iframe')?.getAttribute('referrerpolicy')).toBe('no-referrer')
  })
})
