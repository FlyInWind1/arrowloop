// The pictures of the Pairing tile, drawn as BombVault draws its own: one per
// step card, in GlimStone's house style (components/art.tsx). A phrase is made
// on the first instance, entered on the next, and the two approve each other.
// Each comes together from its depths as it appears and ends on a small
// payoff; the third keeps a sealed letter travelling between the instances.
import type { CSSProperties } from 'react'

import { ART, Kit, Mote, Part, Plinth, Seal } from '../../../components/art'
import { LOGO_GOLD, LogoMark } from '../../../components/LogoMark'
import { TravelLine } from '../../welcomeArt'

/** An instance, by its middle: the logo itself, standing free. */
function Instance({ x, y, size }: { x: number; y: number; size: number }) {
  return (
    <g transform={`translate(${x - size / 2} ${y - size / 2})`}>
      <LogoMark size={size} style={{ color: LOGO_GOLD }} />
    </g>
  )
}

/** The drawing on step card 1, 2 or 3. */
export function StepPicture({ step }: { step: 1 | 2 | 3 }) {
  if (step === 1) {
    return (
      <svg viewBox="0 0 240 150" aria-hidden="true" data-step={step} className={`al-scene-pic ${ART}`}>
        <Part name="plinth">
          <Plinth x={92} bottom={139} width={94} />
        </Part>
        <Part name="sheet" layer={1}>
          <Kit name="sheet" only={['sheet-body']} x={92} y={76} width={94} />
        </Part>
        <Part name="words" layer={2}>
          <rect className="glim-art-fill-accent" x="58" y="32" width="34" height="8" rx="4" />
          {Array.from({ length: 12 }, (_, k) => (
            <rect key={k} className="glim-art-fill-detail" x={58 + (k % 2) * 36} y={50 + Math.floor(k / 2) * 12} width={k % 3 === 1 ? 24 : 30} height="6" rx="3" />
          ))}
        </Part>
        <Part name="key" layer={3}>
          <g className="glim-art-pop">
            <Kit name="key" x={178} y={114} width={80} />
          </g>
        </Part>
        <Part name="mote" layer={4}>
          <Mote x={160} y={86} r={4.5} />
        </Part>
      </svg>
    )
  }
  if (step === 2) {
    return (
      <svg viewBox="0 0 240 150" aria-hidden="true" data-step={step} className={`al-scene-pic ${ART}`}>
        <Part name="computer" layer={1}>
          <Kit name="computer" x={98} y={76} width={130} />
        </Part>
        <Part name="words" layer={2}>
          {Array.from({ length: 8 }, (_, k) => (
            <rect key={k} className="glim-art-fill-accent" x={52 + (k % 3) * 32} y={38 + Math.floor(k / 3) * 15} width="26" height="8" rx="4" />
          ))}
          <rect className="glim-art-fill-cut" x="118" y="67" width="3" height="12" rx="1.5" />
        </Part>
        <Part name="lock" layer={3}>
          <g className="glim-art-pop">
            <Kit name="padlock" x={196} y={106} width={44} />
          </g>
        </Part>
        <Part name="mote" layer={4}>
          <Mote x={222} y={74} r={4} />
        </Part>
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 240 150" aria-hidden="true" data-step={step} className="al-scene-pic glim-art glim-travel glim-art-scene">
      <Part name="way" layer={1}>
        <TravelLine from={84} to={156} y={90} />
      </Part>
      <Part name="instances" layer={2}>
        <Instance x={46} y={90} size={66} />
      </Part>
      <g className="glim-travel-station">
        <Part name="other" layer={3}>
          <Instance x={194} y={90} size={66} />
          <circle cx="194" cy="90" r="40" strokeWidth="3" className="glim-travel-ring" />
        </Part>
      </g>
      <Part name="letter" layer={4}>
        <g className="glim-travel-parcel" style={{ '--travel-reach': '62px' } as CSSProperties}>
          <Kit name="letter" x={148} y={90} width={26} />
        </g>
      </Part>
      <Seal x={120} y={42} r={15} layer={5} />
    </svg>
  )
}

/** The glyphs of the phrase card: its two ways in, and the next step and the path to it. */
export function PhraseGlyph({ kind, size = 16 }: { kind: 'create' | 'enter' | 'arrow' | 'chevron'; size?: number }) {
  const common = {
    viewBox: '0 0 20 20',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
    className: 'shrink-0',
  }
  switch (kind) {
    case 'create':
      return (
        <svg {...common} strokeWidth={1.8}>
          <rect x="3" y="3" width="14" height="14" rx="3.5" />
          <path d="M10 6.8v6.4M6.8 10h6.4" />
        </svg>
      )
    case 'enter':
      return (
        <svg {...common} strokeWidth={1.6}>
          <rect x="2.5" y="5" width="15" height="10" rx="2.2" />
          <path d="M5.5 8.2h.01M8.5 8.2h.01M11.5 8.2h.01M14.5 8.2h.01M6.5 11.8h7" />
        </svg>
      )
    case 'arrow':
      return (
        <svg {...common} strokeWidth={2.4} className="shrink-0 rtl:-scale-x-100">
          <path d="M3.8 10h11.9M11.3 5.6 15.7 10l-4.4 4.4" />
        </svg>
      )
    case 'chevron':
      return (
        <svg {...common} strokeWidth={2.4} className="shrink-0 rtl:-scale-x-100">
          <path d="M7.5 4.2 13.3 10l-5.8 5.8" />
        </svg>
      )
  }
}
