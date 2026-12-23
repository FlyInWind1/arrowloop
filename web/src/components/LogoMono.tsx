import { LOGO_BOX, LOGO_SHAPES } from '../lib/logoShapes'

/** The app's own mark in the current colour. The thin stroke closes the seams between shapes that touch. */
export function LogoMono({ className }: { className?: string }) {
  return (
    <svg viewBox={LOGO_BOX} className={className} fill="currentColor" stroke="currentColor" strokeWidth={1.5} aria-hidden focusable="false">
      {LOGO_SHAPES.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )
}
