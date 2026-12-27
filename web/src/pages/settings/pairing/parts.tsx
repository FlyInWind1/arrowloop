// The small pieces the pairing cards share.
import { watchButtonRowFit, type InstanceKind } from '@glimstone/core'
import { ConnectionRow, type ConnectionAction } from '@glimstone/react/ConnectionRow'
import { KindGlyph } from '@glimstone/react/KindGlyph'
import type { CSSProperties, ReactNode } from 'react'

import { LogoMark } from '../../../components/LogoMark'
import { Badge } from '../../../lib/glimstone/Badge'

/** A stack of instance rows. */
export function Rows({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-3">{children}</div>
}

// The rows carry only buttons of their own, never the stock test, edit and remove.
const NO_STOCK = { test: '', edit: '', remove: '' }

/**
 * One instance of the group as a connection row: the glyph of where it runs
 * on its tile, the name with its route or the mark of this instance, its kind
 * and anything amiss in the line under that, and its buttons at the end. Being
 * in the list already says it is paired. An instance that named no kind keeps
 * the logo, whose rings take the tile's ink, since the gold of the drawing
 * would vanish on the default yellow accent.
 */
export function Instance({
  name,
  kind,
  glyph,
  badges,
  state,
  note,
  actions,
}: {
  name: string
  kind?: string
  glyph?: InstanceKind
  badges?: ReactNode
  state?: ReactNode
  note?: string
  actions?: ConnectionAction[]
}) {
  return (
    <ConnectionRow name={name} mark={glyph ? <KindGlyph kind={glyph} size={32} /> : <LogoMark />} badges={badges} actions={actions} text={NO_STOCK}>
      {(kind || state) && (
        <div className="flex flex-wrap items-center gap-2">
          {kind && <Badge>{kind}</Badge>}
          {state}
        </div>
      )}
      {note && <p className="glim-connection-status text-meta text-stone-textMuted">{note}</p>}
    </ConnectionRow>
  )
}

/** A card's own buttons, under its content at the end. */
export function CardFoot({ children }: { children: ReactNode }) {
  return <div ref={watchButtonRowFit} className="glim-button-row mt-auto gap-2">{children}</div>
}

/** clock writes seconds as minutes and seconds, 75 as "1:15". */
export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** A line under the group that says it is still waiting, with three breathing dots. */
export function WaitRow({ text, seconds }: { text: string; seconds?: number }) {
  return (
    <div className="flex items-center gap-3 border-t border-stone-border/60 pt-3 text-stone-textSub">
      <span className="flex shrink-0 gap-1" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span key={i} className="al-wait-dot h-1.5 w-1.5 rounded-full bg-accentGlyph" style={{ '--dot': i } as CSSProperties} />
        ))}
      </span>
      <span className="text-body">{text}</span>
      {seconds !== undefined && <span className="glim-num ms-auto text-meta text-stone-textMuted">{clock(seconds)}</span>}
    </div>
  )
}
