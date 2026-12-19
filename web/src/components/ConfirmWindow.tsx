import { useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { componentText } from '@glimstone/core'

import { ConfirmDialog, type ConfirmDialogProps } from '../lib/glimstone/ConfirmDialog'
import { useT } from '../lib/i18n'
import { useModal } from '../lib/modal'

/**
 * GlimStone's confirmation with the part its file leaves to the app: drawn in
 * the body, so a card that slides in cannot clip it, with Escape, a focus trap
 * and the focus handed back on close. Escape answers Cancel and closes only
 * the confirmation, not a window it was asked from. A confirmAsk asks in the
 * app's language.
 */
export function ConfirmWindow(props: Omit<ConfirmDialogProps, 'ref'>) {
  const card = useRef<HTMLDivElement>(null)
  // Cancel has autofocus, which is where the focus has to start.
  useModal(card, props.onCancel, { focus: 'keep' })
  const { lang } = useT()
  const words = useMemo(() => componentText(lang).confirmButton, [lang])
  const ask = props.confirmAsk && { text: words, ...props.confirmAsk }
  return createPortal(<ConfirmDialog {...props} confirmAsk={ask} ref={card} />, document.body)
}
