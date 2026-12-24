import { useT } from '../lib/i18n'
import { runMark } from '../lib/runMarks'
import { RUN_SIGN, runSaid } from '../lib/runSign'
import type { Run } from '../lib/api'

/** How a run ended, as its sign on a tint of the same colour, in the corner of the shape setting. */
export function RunTile({ run }: { run: Run }) {
  const { t } = useT()
  const mark = runMark(run)
  const name = runSaid(mark, run.Conflicts, t)
  const { line, fill } = RUN_SIGN[mark]
  return (
    <span className="al-run-tile" data-run={mark} data-tip={name} aria-label={name} role="img">
      <svg viewBox="0 0 40 40" aria-hidden>
        {line && (
          <path className="glim-check-draw" pathLength={1} d={line} fill="none" stroke="currentColor" strokeWidth={4.6} strokeLinecap="round" strokeLinejoin="round" />
        )}
        {fill && <path d={fill} fill="currentColor" />}
      </svg>
    </span>
  )
}
