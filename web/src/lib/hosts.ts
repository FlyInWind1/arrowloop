import { useEffect, useState } from 'react'

import { api, type HostNames } from './api'
import { inDesktopWindow } from './desk'
import { signIn } from './signIn'

/**
 * The host names this instance opens under, null where it asks for none. Read
 * again when somebody comes back to the page, since they were refused in
 * another tab, and after a change of the password.
 */
export function useHosts(): [HostNames | null, (names: HostNames) => void] {
  const [names, setNames] = useState<HostNames | null>(null)
  useEffect(() => {
    // The desktop window opens under no name, and its engine has no list.
    if (inDesktopWindow()) return
    let live = true
    const read = () =>
      void api.hosts().then(
        (next) => live && setNames(next),
        () => live && setNames(null),
      )
    read()
    window.addEventListener('focus', read)
    const stop = signIn.subscribe(read)
    return () => {
      live = false
      window.removeEventListener('focus', read)
      stop()
    }
  }, [])
  return [names, setNames]
}
