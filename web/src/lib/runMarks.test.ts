import { describe, expect, it } from 'vitest'

import type { Job, Run } from './api'
import { anyStopped, jobRunMarks } from './runMarks'

const ok = { Err: '', Conflicts: 0, Stopped: false } as Run
const failed = { ...ok, Err: 'boom' }
const conflict = { ...ok, Conflicts: 2, Undecided: 1 }
const stopped = { ...ok, Stopped: true }

const job = (recent: Run[]) => ({ name: 'photos', recent }) as Job

describe('a job on its run strip', () => {
  it('marks each run by how it went, newest first', () => {
    expect(jobRunMarks(job([failed, conflict, stopped, ok]))).toEqual(['fail', 'warn', 'stopped', 'ok'])
  })

  it('shows at most the last ten runs', () => {
    expect(jobRunMarks(job(Array(14).fill(ok)))).toHaveLength(10)
  })

  it('shows a run a brake holds as the newest warning, since it never reaches the history', () => {
    const marks = jobRunMarks(job(Array(14).fill(ok)), true)
    expect(marks).toHaveLength(10)
    expect(marks[0]).toBe('warn')
  })

  it('names the grey of a stopped run only where one of the jobs shows one', () => {
    expect(anyStopped([job([ok]), job([failed])])).toBe(false)
    expect(anyStopped([job([ok]), job([ok, stopped])])).toBe(true)
    expect(anyStopped([job([...Array(10).fill(ok), stopped])])).toBe(false)
  })
})
