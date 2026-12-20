import { useState } from 'react'

/**
 * A set of ids kept in this browser, since what is folded on one screen is
 * nobody else's business, and a toggle that puts one in or takes it out.
 */
export function useKeptSet(key: string): [ReadonlySet<string>, (id: string) => void] {
  const [kept, setKept] = useState<ReadonlySet<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) ?? '[]') as string[])
    } catch {
      return new Set()
    }
  })
  function toggle(id: string) {
    const next = new Set(kept)
    if (!next.delete(id)) next.add(id)
    setKept(next)
    try {
      localStorage.setItem(key, JSON.stringify([...next]))
    } catch {
      // A browser that keeps nothing still toggles for this visit.
    }
  }
  return [kept, toggle]
}
