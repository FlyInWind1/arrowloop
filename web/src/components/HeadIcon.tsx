import type { ReactNode } from 'react'

import { IconTipButton } from '../lib/glimstone/IconTipButton'

const EDGE = { start: '-ms-3', end: '-me-3' } as const

/**
 * A title row's button in a narrow window: its glyph alone, without a ground,
 * in a square a finger can hit. `edge` lines the glyph up with that end of the row.
 */
export function HeadIcon({ label, edge, onClick, children }: { label: string; edge: keyof typeof EDGE; onClick: () => void; children: ReactNode }) {
  return (
    <IconTipButton
      tip={label}
      onClick={onClick}
      className={`glim-btn-bare glim-press grid h-12 w-12 shrink-0 place-items-center rounded-control text-stone-text [&_svg]:h-6 [&_svg]:w-6 ${EDGE[edge]}`}
    >
      {children}
    </IconTipButton>
  )
}
