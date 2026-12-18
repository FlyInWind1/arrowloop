import { runsText, type RunsText, type RunsWords } from '@glimstone/core'
import { useMemo } from 'react'

import { useT } from './i18n'

const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'] as const

/** A sentence in every plural form, which the tables spell out one key a form. */
function forms(word: (form: (typeof FORMS)[number]) => string): RunsWords['runs'] {
  return Object.fromEntries(FORMS.map((form) => [form, word(form)])) as RunsWords['runs']
}

/**
 * The words of GlimStone's run strip, band and day list in ArrowLoop's own
 * table, whose warning also covers a run a brake held. Dates follow the
 * region, as every other date in the app does.
 */
export function useRunsText(): RunsText {
  const { t, locale } = useT()
  return useMemo(
    () =>
      runsText(
        {
          marks: { ok: t('runStrip.ok'), fail: t('runStrip.fail'), warn: t('runStrip.warn'), stopped: t('runStrip.stopped') },
          order: t('runStrip.order'),
          none: t('runStrip.none'),
          tally: t('runStrip.tally'),
          // The band spans a month, so its days take no singular, and GlimStone fills them in as the count.
          window: { other: t('runBand.window', { days: '{count}' }) },
          failedOf: { other: t('runBand.failedOf') },
          last: t('runBand.last'),
          ran: t('runBand.ran'),
          failed: t('runBand.failed'),
          today: t('runDay.today'),
          yesterday: t('runDay.yesterday'),
          runs: forms((form) => t(`runDay.runs.${form}`)),
          nothingToday: t('runDay.nothingToday'),
          clock: t('runDay.clock'),
          unchanged: t('runDay.unchanged'),
          moreQuiet: forms((form) => t(`runDay.moreQuiet.${form}`)),
          allQuiet: forms((form) => t(`runDay.allQuiet.${form}`)),
          show: t('runDay.show'),
          hide: t('runDay.hide'),
          badges: { running: t('status.running'), stopped: t('status.stopped') },
        },
        locale,
      ),
    [t, locale],
  )
}
