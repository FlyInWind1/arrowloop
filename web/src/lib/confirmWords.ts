import { componentText, type ConfirmButtonText } from '@glimstone/core'
import { useMemo } from 'react'

import { useT } from './i18n'

/** What a button that asks before it acts says, in the app's language. */
export function useConfirmWords(): ConfirmButtonText {
  const { lang } = useT()
  return useMemo(() => componentText(lang).confirmButton, [lang])
}
