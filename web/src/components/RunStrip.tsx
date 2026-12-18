import { useT, type TranslationKey } from '../lib/i18n'

/** How a run went: fine, failed, done with a warning such as a conflict, or stopped by hand. */
export type RunMark = 'ok' | 'fail' | 'warn' | 'stopped'

type StripMark = RunMark | 'none'

/** How many runs a strip shows. */
export const RUN_STRIP_LENGTH = 10

const FILL: Record<StripMark, string> = {
  ok: 'bg-statusOkSolid',
  fail: 'bg-statusFailSolid',
  warn: 'bg-statusWarnSolid',
  stopped: 'bg-statusNeutralSolid',
  none: 'bg-[color-mix(in_srgb,var(--stone-text-muted)_16%,transparent)]',
}

const MARK_WORD: Record<RunMark, TranslationKey> = {
  ok: 'runStrip.ok',
  fail: 'runStrip.fail',
  warn: 'runStrip.warn',
  stopped: 'runStrip.stopped',
}

/** The last ten runs, oldest on the left, padded with empty pills in front. */
function stripMarks(runs: readonly RunMark[]): StripMark[] {
  const shown = runs.slice(0, RUN_STRIP_LENGTH).reverse()
  return [...Array<StripMark>(RUN_STRIP_LENGTH - shown.length).fill('none'), ...shown]
}

/** One pill per run, newest on the right in every language, as the legend says. `runs` come newest first. */
export function RunStrip({ runs }: { runs: readonly RunMark[] }) {
  const { t } = useT()
  const marks = stripMarks(runs)
  const counted = (['ok', 'fail', 'warn', 'stopped'] as const)
    .map((m) => [m, marks.filter((x) => x === m).length] as const)
    .filter(([, n]) => n > 0)
    .map(([m, n]) => t('runStrip.tally', { count: n, mark: t(MARK_WORD[m]) }))
  return (
    <span
      role="img"
      aria-label={`${t('runStrip.order')}: ${counted.join(', ') || t('runStrip.none')}`}
      data-testid="run-strip"
      className="flex shrink-0 items-center gap-0.5 [direction:ltr]"
    >
      {marks.map((m, i) => (
        <span key={i} className={`h-[1.125rem] w-1.5 rounded-[2px] ${FILL[m]}`} />
      ))}
    </span>
  )
}

/** What the strip's colours mean. Grey stopped runs are rare, so only a list with one of them names it. */
export function RunLegend({ stopped }: { stopped: boolean }) {
  const { t } = useT()
  const shown: RunMark[] = stopped ? ['ok', 'fail', 'warn', 'stopped'] : ['ok', 'fail', 'warn']
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-meta text-stone-textSub">
      {shown.map((m) => (
        <span key={m} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`h-3 w-1.5 rounded-[2px] ${FILL[m]}`} />
          {t(MARK_WORD[m])}
        </span>
      ))}
      <span className="ms-auto">{t('runStrip.order')}</span>
    </div>
  )
}
