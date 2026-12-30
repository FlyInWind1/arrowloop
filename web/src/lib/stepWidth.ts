// Step cards side by side keep their heading on one line, so the grid needs
// to know how wide the widest heading is in the page's own font.

import { useLayoutEffect, useRef, useState } from 'react'

/** How wide a step card has to be for its heading badges to stay on one line,
 *  with the room StepCard leaves beside them. */
function headingWidth(root: HTMLElement): number {
  const heads = Array.from(root.querySelectorAll<HTMLElement>('[data-step-head]'))
  if (heads.length === 0) return 0
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  const widths = heads.map((head) => {
    const badges = Array.from(head.children as HTMLCollectionOf<HTMLElement>)
    const gap = parseFloat(getComputedStyle(head).columnGap) || 0
    return badges.reduce((sum, badge) => sum + badge.scrollWidth, 0) + gap * (badges.length - 1)
  })
  return Math.ceil(Math.max(0, ...widths) + 3.25 * rem)
}

/** Measures the width a step card needs for its heading to stay on one line,
 *  again whenever the grid changes size or `words` changes. */
export function useStepMin(words: string) {
  const grid = useRef<HTMLDivElement>(null)
  const [stepMin, setStepMin] = useState(0)
  useLayoutEffect(() => {
    const root = grid.current
    if (!root) return
    const measure = () => setStepMin(headingWidth(root))
    measure()
    // The badges are measured in the page's font, which can arrive later.
    void document.fonts?.ready.then(measure)
    const watch = new ResizeObserver(measure)
    watch.observe(root)
    return () => watch.disconnect()
  }, [words])
  return { grid, stepMin }
}
