import { ConfirmButton, type ConfirmButtonProps } from '@glimstone/react/ConfirmButton'

import { useConfirmWords } from '../lib/confirmWords'

/** GlimStone's ConfirmButton, asking in the app's language. */
export function AskButton(props: Omit<ConfirmButtonProps, 'text'>) {
  return <ConfirmButton text={useConfirmWords()} {...props} />
}
