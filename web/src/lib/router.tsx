import { useMemo, useSyncExternalStore, type ComponentProps } from 'react'

import { at, inApp } from './base'

// The browser's own history is the router's state, which is all an app of a
// dozen addresses needs: a bookmark, Back and Ctrl-click work without a
// routing library. The app names its addresses from its own root, which lies
// under the page's base.

const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('popstate', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('popstate', listener)
  }
}

/** What a history entry holds: the address where the browser keeps the page's own, and whether the app asked for a start. */
type Entry = { to?: string; start?: true } | null

const here = () => (window.history.state as Entry)?.to ?? inApp(window.location.pathname) + window.location.search

/**
 * Goes to an address inside the app. Asking for the address already shown adds
 * no history entry, so Back still leaves it in one step. `start` asks the page
 * to begin its work at once, which an address alone cannot.
 */
export function navigate(to: string, { replace = false, start = false }: { replace?: boolean; start?: boolean } = {}) {
  if (to === here()) return
  const change = replace ? 'replaceState' : 'pushState'
  const entry: Entry = start ? { start } : null
  try {
    // The fragment is the look a window on another instance was given, which
    // the page needs again when it is loaded once more.
    window.history[change](entry, '', at(to) + window.location.hash)
  } catch {
    // In a sandboxed window WebKit and older Chromium releases refuse another
    // address, but take an entry that keeps the old one.
    window.history[change]({ to, ...entry } satisfies Entry, '')
  }
  for (const listener of listeners) listener()
}

/** Whether the app itself asked the page it went to last to start at once. */
export const startAsked = () => (window.history.state as Entry)?.start === true

export function useLocation(): { pathname: string; search: URLSearchParams } {
  const at = useSyncExternalStore(subscribe, here)
  return useMemo(() => {
    const url = new URL(at, window.location.origin)
    return { pathname: url.pathname, search: url.searchParams }
  }, [at])
}

/**
 * A real link, so the browser offers to open it beside the current page, that
 * goes there without a reload on a plain click.
 */
export function Link({ to, onClick, ...rest }: Omit<ComponentProps<'a'>, 'href'> & { to: string }) {
  return (
    <a
      href={at(to)}
      {...rest}
      onClick={(e) => {
        onClick?.(e)
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        navigate(to)
      }}
    />
  )
}
