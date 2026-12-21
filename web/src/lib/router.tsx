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

/** What a history entry holds where the browser keeps the page's address as it was. */
type Entry = { to?: string } | null

const here = () => (window.history.state as Entry)?.to ?? inApp(window.location.pathname) + window.location.search

/**
 * Goes to an address inside the app. Asking for the address already shown adds
 * no history entry, so Back still leaves it in one step.
 */
export function navigate(to: string, { replace = false }: { replace?: boolean } = {}) {
  if (to === here()) return
  const change = replace ? 'replaceState' : 'pushState'
  try {
    window.history[change](null, '', at(to))
  } catch {
    // In a sandboxed window WebKit and older Chromium releases refuse another
    // address, but take an entry that keeps the old one.
    window.history[change]({ to } satisfies Entry, '')
  }
  for (const listener of listeners) listener()
}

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
