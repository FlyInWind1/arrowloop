import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

import { CoffeeDialog } from '../lib/glimstone/CoffeeDialog'
import { COFFEE_WIDGET } from '../lib/donate'
import { useT } from '../lib/i18n'

/** The coffee window's Escape and focus, around GlimStone's dialog, drawn in the body so a scrolled page cannot push it up. */
export function CoffeeDonate({ onClose }: { onClose: () => void }) {
  const { t } = useT()
  const cardRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    cardRef.current?.focus()
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <CoffeeDialog
      widgetUrl={COFFEE_WIDGET}
      text={{
        title: 'Buy Me a Coffee',
        // The giving windows go straight from the logo to the giving, as the crypto one does.
        appeal: '',
        intro: '',
        closeLabel: t('common.close'),
      }}
      onClose={onClose}
      ref={cardRef}
    />,
    document.body,
  )
}
