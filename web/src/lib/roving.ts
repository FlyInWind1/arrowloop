import type { KeyboardEvent } from 'react'

/**
 * Moves the focus along a row of tabs or radios with the arrow keys, Home and
 * End, and chooses what it lands on. Up and down count as well, since such a
 * row wraps in a narrow window.
 */
export function rovingKeys(e: KeyboardEvent<HTMLElement>) {
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>(':scope > [role]')]
  const at = items.indexOf(document.activeElement as HTMLElement)
  const rtl = document.documentElement.dir === 'rtl'
  const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 1, ArrowUp: -1 }[e.key]
  const to = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : step && at >= 0 ? (at + step + items.length) % items.length : -1
  if (to < 0) return
  e.preventDefault()
  items[to]!.focus()
  items[to]!.click()
}
