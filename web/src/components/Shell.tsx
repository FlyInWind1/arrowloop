import { EmptyState } from '@glimstone/react/EmptyState'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { useStagger } from '../lib/animate'
import { subscribeRainbow } from '../lib/appearance'
import { EmptyPicture, type EmptyKind } from './emptyArt'

// The app's own small layout pieces. The controls themselves are GlimStone's,
// copied unedited into lib/glimstone/.

/**
 * Re-renders when the rainbow changes. Its state lives on the document root
 * outside React, so anything that asks for a colour has to be woken.
 */
export function useRainbow(): number {
  const [version, setVersion] = useState(0)
  useEffect(() => subscribeRainbow(() => setVersion((v) => v + 1)), [])
  return version
}

/**
 * Cards stack on one shared 40px rhythm, room for each card's title badge. A
 * tab's cards arrive one after another, and so does a card added later.
 */
export function Stack({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useStagger(box)
  return (
    <div ref={box} className="flex flex-col gap-8">
      {children}
    </div>
  )
}

/** A list whose rows arrive one after another, and a row added later at once. */
export function Rows({ className, children }: { className: string; children: ReactNode }) {
  const box = useRef<HTMLUListElement>(null)
  useStagger(box)
  return (
    <ul ref={box} className={className}>
      {children}
    </ul>
  )
}

/** Tabular figures, so a changing count does not jitter sideways. */
export function Num({ children }: { children: ReactNode }) {
  return <span className="glim-num">{children}</span>
}

/** A hairline separator, as much of a line as the design language allows. */
export function Rule() {
  return <div className="h-px w-full" style={{ background: 'var(--hairline)' }} />
}

/** A card's one-line state, with a dot that is lit while the thing is on. */
export function StateLine({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span
        aria-hidden
        className={`inline-block h-2 w-2 shrink-0 rounded-full ${on ? 'bg-statusOkSolid' : 'bg-stone-textMuted'}`}
      />
      <span className="text-body text-stone-text">{children}</span>
    </div>
  )
}

/**
 * What a list or card shows while it holds nothing, as GlimStone's empty state
 * with a picture of what is missing and a title, so every empty card looks
 * alike. The way out sits in the page's action bar. A wait passes neither,
 * since nothing is known to be missing yet.
 */
export function Empty({ children, art }: { children: string; art?: EmptyKind }) {
  const picture = art && (
    <span className="glim-empty-art">
      <EmptyPicture kind={art} />
    </span>
  )
  return <EmptyState nested glyph={picture} title={children} />
}
