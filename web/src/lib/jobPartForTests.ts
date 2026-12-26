import { fireEvent, screen } from '@testing-library/react'

/** Opens the part of the job form whose tab starts with `name`, and returns its panel. */
export function openPart(name: string): HTMLElement {
  const tab = screen.getAllByRole('tab').find((el) => el.hasAttribute('aria-controls') && el.textContent?.startsWith(name))
  if (!tab) throw new Error(`no tab called ${name}`)
  fireEvent.click(tab)
  return document.getElementById(tab.getAttribute('aria-controls')!)!
}
