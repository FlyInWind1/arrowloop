import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { Rows } from './Shell'

/** How many rows are drawn or left out together. */
const PART = 50

/** How far outside the window rows are already drawn. */
const AHEAD = '1000px 0px'

/**
 * A list that may run to a hundred thousand rows. A browser takes about
 * 300 KB for each row of a plan, so only the rows near the window are drawn
 * and the others keep their height empty.
 *
 * `children` draws one row, and a new function redraws every row in reach.
 */
export function LongList<T>({ items, className, children }: { items: T[]; className: string; children: (item: T) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState<ReadonlySet<number>>(new Set([0]))
  const [rowHeight, setRowHeight] = useState(0)
  const left = useRef(new Map<number, number>())
  const parts = useMemo(
    () => Array.from({ length: Math.ceil(items.length / PART) }, (_, i) => items.slice(i * PART, (i + 1) * PART)),
    [items],
  )

  useLayoutEffect(() => {
    if (parts.length > 1) setRowHeight(box.current!.firstElementChild!.getBoundingClientRect().height / PART)
  }, [parts])

  useEffect(() => {
    if (parts.length < 2) return
    const watcher = new IntersectionObserver(
      (entries) => {
        const come: number[] = []
        const gone: number[] = []
        for (const { target, isIntersecting, boundingClientRect } of entries) {
          const at = Number((target as HTMLElement).dataset.partOfList)
          if (isIntersecting) come.push(at)
          // The first part stays, or its rows would arrive again on the way up.
          else if (at > 0 && !target.contains(document.activeElement)) {
            left.current.set(at, boundingClientRect.height)
            gone.push(at)
          }
        }
        setNear((was) => new Set([...was, ...come].filter((at) => !gone.includes(at))))
      },
      { root: box.current!.closest('main'), rootMargin: AHEAD },
    )
    for (const part of box.current!.children) watcher.observe(part)
    return () => watcher.disconnect()
  }, [parts])

  return (
    <div ref={box} className={className}>
      {parts.map((part, at) => {
        const drawn = near.has(at)
        return (
          <div
            key={at}
            data-part-of-list={at}
            style={drawn ? undefined : { height: left.current.get(at) ?? part.length * rowHeight }}
          >
            {drawn && <Part items={part} className={className} arrives={at === 0} draw={children} />}
          </div>
        )
      })}
    </div>
  )
}

const Part = memo(function Part<T>({
  items,
  className,
  arrives,
  draw,
}: {
  items: T[]
  className: string
  arrives: boolean
  draw: (item: T) => ReactNode
}) {
  const rows = items.map(draw)
  return arrives ? <Rows className={className}>{rows}</Rows> : <ul className={className}>{rows}</ul>
}) as <T>(props: { items: T[]; className: string; arrives: boolean; draw: (item: T) => ReactNode }) => ReactNode
