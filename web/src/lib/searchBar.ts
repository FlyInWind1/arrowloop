import { useSyncExternalStore } from 'react'

interface SearchBar {
  open: boolean
  toggle: () => void
}

let bar: SearchBar | null = null
const watchers = new Set<() => void>()

/** The settings page puts its search here, for the magnifier in the rail outside it. */
export function offerSearchBar(next: SearchBar | null): void {
  bar = next
  for (const watcher of watchers) watcher()
}

function watch(watcher: () => void): () => void {
  watchers.add(watcher)
  return () => watchers.delete(watcher)
}

/** The search of the open settings page, or null while none is open. */
export function useSearchBar(): SearchBar | null {
  return useSyncExternalStore(watch, () => bar)
}
