/**
 * The paired instances in short, as the Overview sums them up: how many are
 * connected and which are not. One that is only away is no fault, so the
 * summary warns only for one that waits or answered with an error.
 */
export function sumInstances<T extends { state: string }>(instances: T[]) {
  const others = instances.filter((other) => other.state !== 'ok')
  return {
    connected: instances.length - others.length,
    others,
    tone: others.every((other) => other.state === 'away') ? ('ok' as const) : ('warn' as const),
  }
}
