import { DirectionGlyph, directionKey } from './Direction'
import { IconPhone } from './glyphs'
import { placeFace } from './JobWay'
import type { Job } from '../lib/api'
import { placeOf, sideParts } from '../lib/entryLabel'
import { useT } from '../lib/i18n'
import { usePlaces } from '../lib/places'

/**
 * The two places a job joins, side by side with the direction between them,
 * as the phone app draws them. The folder leads and wraps rather than being
 * cut, since its end is what tells two similar jobs apart.
 */
export function JobPlaces({ job }: { job: Pick<Job, 'left' | 'right' | 'direction' | 'running'> }) {
  const { t } = useT()
  const way = t(directionKey[job.direction])
  return (
    // Left and right keep their places in every language, so the arrow points
    // the way its name says.
    <div className="relative grid grid-cols-2 gap-2 [direction:ltr]">
      <PlaceTile path={job.left} />
      <PlaceTile path={job.right} />
      <span className="pointer-events-none absolute inset-x-0 top-4 flex justify-center">
        <span role="img" aria-label={way} className="al-place-knob flex h-11 w-11 items-center justify-center rounded-full">
          <DirectionGlyph direction={job.direction} size={20} flowing={job.running} />
        </span>
      </span>
    </div>
  )
}

function PlaceTile({ path }: { path: string }) {
  const { t } = useT()
  const { drives, targets, device } = usePlaces()
  const { folder, place } = sideParts(path, drives, t)
  const onPhone = device && placeOf(path, drives).kind === 'device'
  return (
    <div data-testid="job-place" className="glim-subcard flex min-w-0 flex-col items-center gap-2 px-3 py-4 rtl:[direction:rtl]">
      <span className="al-place-plate flex h-11 w-11 shrink-0 items-center justify-center rounded-control">
        {onPhone ? <IconPhone /> : placeFace(path, targets, drives).mark}
      </span>
      <span data-testid="job-place-words" className="flex w-full flex-col gap-0.5 text-center [overflow-wrap:anywhere]">
        {/* A path that starts with a slash would show it at the wrong end in a right-to-left language. */}
        <span dir="auto" className="text-body font-semibold">
          {folder}
        </span>
        <span className="text-subline text-stone-textMuted">{place ?? t(device ? 'phone.thisPhone' : 'side.onDevice')}</span>
      </span>
    </div>
  )
}
