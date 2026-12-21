// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { navigate, useLocation } from './router'

const WINDOW = '/remote/9497e7dd/KEY/'

/** Lets the history take only the address the page was loaded from, as WebKit does in a sandboxed frame. */
function refuseOtherAddresses() {
  for (const name of ['pushState', 'replaceState'] as const) {
    const real = window.history[name].bind(window.history)
    vi.spyOn(window.history, name).mockImplementation((state, title, url) => {
      if (url !== undefined && new URL(String(url), location.href).pathname !== WINDOW) {
        throw new DOMException('Blocked attempt to change session history URL', 'SecurityError')
      }
      real(state, title, url)
    })
  }
}

beforeEach(() => {
  window.history.replaceState(null, '', WINDOW)
  document.head.innerHTML = `<base href="${WINDOW}">`
})

afterEach(() => {
  vi.restoreAllMocks()
  document.head.innerHTML = ''
  window.history.replaceState(null, '', '/')
})

it('shows the page it is sent to where the browser refuses its address', () => {
  refuseOtherAddresses()
  const { result } = renderHook(useLocation)
  act(() => navigate('/jobs', { replace: true }))
  expect(result.current.pathname).toBe('/jobs')
  act(() => navigate('/trash?job=Photos'))
  expect(result.current.pathname).toBe('/trash')
  expect(result.current.search.get('job')).toBe('Photos')
})

it('goes back where the browser refuses the addresses', async () => {
  refuseOtherAddresses()
  const { result } = renderHook(useLocation)
  act(() => navigate('/jobs', { replace: true }))
  act(() => navigate('/history'))
  await act(async () => {
    const back = new Promise((done) => window.addEventListener('popstate', done, { once: true }))
    window.history.back()
    await back
  })
  expect(result.current.pathname).toBe('/jobs')
})

it('puts the page into the address where the browser takes it', () => {
  const { result } = renderHook(useLocation)
  act(() => navigate('/jobs'))
  expect(window.location.pathname).toBe(`${WINDOW}jobs`)
  expect(result.current.pathname).toBe('/jobs')
})
