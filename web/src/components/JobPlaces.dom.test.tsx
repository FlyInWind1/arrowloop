// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import type { Remote } from '../lib/api'
import { Places } from '../lib/places'
import { JobPlaces } from './JobPlaces'

afterEach(cleanup)

const nas = { name: 'nas', type: 'sftp', settings: [] } as unknown as Remote

function tiles(over: { left?: string; right?: string; direction?: 'both' | 'leftToRight' | 'rightToLeft'; device?: boolean; targets?: Remote[] } = {}) {
  const job = { left: over.left ?? '/data/photos', right: over.right ?? 'nas:backup/photos', direction: over.direction ?? 'both', running: false } as const
  render(
    <Places.Provider value={{ jobs: [], drives: [], targets: over.targets ?? [nas], device: over.device }}>
      <JobPlaces job={job} />
    </Places.Provider>,
  )
  return screen.getAllByTestId('job-place').map((tile) => [...within(tile).getByTestId('job-place-words').children].map((line) => line.textContent))
}

describe('the two places of a job', () => {
  it('leads with the folder and names the target under it', () => {
    expect(tiles()[1]).toEqual(['backup/photos', 'nas'])
  })

  it('calls a folder on the phone by the phone, without the path of its storage', () => {
    expect(tiles({ left: '/storage/emulated/0/DCIM/Camera', device: true })[0]).toEqual(['DCIM/Camera', 'This phone'])
  })

  it('calls a folder on any other device a device folder', () => {
    expect(tiles()[0]).toEqual(['/data/photos', 'Device folder'])
  })

  it('lets the folder set its own reading direction, so its leading slash stays in front', () => {
    tiles()
    expect(screen.getByText('/data/photos').getAttribute('dir')).toBe('auto')
  })

  it('names the direction between them', () => {
    tiles({ direction: 'leftToRight' })
    expect(screen.getByRole('img', { name: 'Only to the right' })).toBeTruthy()
  })
})
