import type { ReactNode } from 'react'
import { isTileMark, type TileMark } from '@glimstone/core'
import { BrandMark } from '@glimstone/react/ReadmeButton'

/**
 * The picked brand's mark and name in one line above a form's fields. The
 * window is already the form's frame, so nothing else stands around them.
 */
export function PickedBrand({ mark, name }: { mark: TileMark | ReactNode; name: string }) {
  return (
    <p className="al-picked-brand flex items-center gap-3 text-body font-semibold text-stone-text">
      <span aria-hidden className="flex h-9 w-11 shrink-0 items-center justify-center">
        {isTileMark(mark) ? <BrandMark svg={mark.svg} /> : mark}
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
    </p>
  )
}
