// The small pieces the pairing cards share, drawn as BombVault's settings rows.
import type { CSSProperties, ReactNode } from 'react'

import { LOGO_GOLD, LogoMark } from '../../../components/LogoMark'

/** A list of rows with a hairline between them. */
export function Rows({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <ul aria-label={label} className="flex flex-col divide-y divide-stone-border/60">
      {children}
    </ul>
  )
}

/**
 * One instance of the group: the logo, its name with a line under it, what to
 * say or do about it, and its badges at the very end. On a narrow card the
 * parts wrap under the name rather than squeeze it.
 */
export function Row({ name, note, badges, children }: { name: string; note?: string; badges?: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
        <LogoMark size={32} style={{ color: LOGO_GOLD }} className="flex-none" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-body text-stone-text [overflow-wrap:anywhere]">{name}</span>
          {note && <span className="text-meta text-stone-textMuted [overflow-wrap:anywhere]">{note}</span>}
        </div>
      </div>
      {children && <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">{children}</div>}
      {badges && <div className="flex flex-wrap items-center justify-end gap-1.5 whitespace-nowrap">{badges}</div>}
    </li>
  )
}

/** A quiet word beside a name, such as what kind of instance it is. */
export function Mark({ children }: { children: ReactNode }) {
  return <span className="text-meta text-stone-textSub">{children}</span>
}

/** A card's own buttons, under its content at the end. */
export function CardFoot({ children }: { children: ReactNode }) {
  return <div className="mt-auto flex flex-wrap items-center justify-end gap-2">{children}</div>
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
