import { Fragment, useState } from 'react'

import { Dialog } from './Dialog'
import { openExternal } from '../lib/external'
import { Button } from '../lib/glimstone/Button'
import { manualPage, PATTERNS_PAGE } from '../lib/handbook'
import { useT } from '../lib/i18n'
import { PATTERN_EXAMPLES } from '../lib/patternExamples'

/** The link beside a pattern box, and the window with examples it opens. */
export function PatternExamples() {
  const { t, lang } = useT()
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <>
      <button type="button" className="text-body font-normal text-accentInk underline-offset-4 hover:underline" onClick={() => setOpen(true)}>
        {t('patterns.examples')}
      </button>
      {open && (
        <Dialog
          title={t('patterns.examples')}
          hint={t('patterns.examplesHint')}
          onClose={close}
          footer={
            <>
              <Button label={t('common.close')} labelKey="common.close" onClick={close} />
              <Button
                label={t('info.manual')}
                labelKey="info.manual"
                tone="accent"
                onClick={() => openExternal(manualPage(lang, PATTERNS_PAGE))}
              />
            </>
          }
        >
          <dl className="grid gap-x-6 gap-y-1 text-body sm:grid-cols-[auto_1fr] sm:gap-y-3">
            {PATTERN_EXAMPLES.map(({ pattern, text }) => (
              <Fragment key={pattern}>
                <dt dir="ltr" className="text-start font-mono font-medium text-stone-text">
                  {pattern}
                </dt>
                <dd className="min-w-0 text-stone-textSub max-sm:mb-3">{t(text)}</dd>
              </Fragment>
            ))}
          </dl>
        </Dialog>
      )}
    </>
  )
}
