/** A run or preview under way, as GET /api/working lists it (internal/web/working.go). */
export interface Working {
  job: string
  id?: string
  preview?: boolean
  /** Still waiting for another job's run to finish. */
  queued?: boolean
  stage?: 'list' | 'compare'
  side?: string
  done?: number
  total?: number
  guess?: boolean
  speed?: number
  /** How much of a run's plan is done, from 0 to 1, as on a RunEvent. */
  share?: number
}
