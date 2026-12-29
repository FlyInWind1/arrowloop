import { createContext, useContext } from 'react'

import type { Remote } from './api'
import type { Drive, Job } from './entryLabel'

// The direction tells the preview whether a job writes both ways, and noTrash
// whether a version it replaces can be had back.
type PlacedJob = Job & { direction?: string; noTrash?: boolean }

/** A target as far as its name and logo need it. Another instance leaves its settings out. */
export type PlacedTarget = Pick<Remote, 'name' | 'label' | 'type' | 'mark'> & Partial<Pick<Remote, 'settings'>>

/**
 * The jobs, drives and targets the log needs to name a side, provided once by
 * App. A target's label is looked up in targetLabels; the targets are here so
 * a page names them again once they are read.
 */
export const Places = createContext<{
  jobs: PlacedJob[]
  drives: Drive[]
  targets: PlacedTarget[]
  /** Whether this device is a phone. */
  device?: boolean
}>({
  jobs: [],
  drives: [],
  targets: [],
})

export function usePlaces() {
  return useContext(Places)
}
