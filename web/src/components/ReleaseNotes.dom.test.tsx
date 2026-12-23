// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { ReleaseNotes } from './ReleaseNotes'

afterEach(cleanup)

it('draws code and links inside bold text', () => {
  const { container } = render(<ReleaseNotes body={'- **You can drop `APP_KEY`, see [the docs](https://example.com).** It stays.'} />)
  const bold = container.querySelector('strong')
  expect(bold?.querySelector('code')?.textContent).toBe('APP_KEY')
  expect(bold?.querySelector('a')?.getAttribute('href')).toBe('https://example.com')
  expect(container.textContent).toBe('You can drop APP_KEY, see the docs. It stays.')
})
