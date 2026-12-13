// The pictures on the welcome page's three step cards, drawn in GlimStone's
// house style (components/art.tsx): a target is added on the first card, a
// job set up on the second, and the third syncs it. Each comes together from
// its depths as it appears and ends on a small payoff; the third keeps a
// sheet travelling to the cloud, as GlimStone's travel pictures do.
import type { CSSProperties } from 'react'

import { ART, Kit, Lit, LitPath, Mote, Part, Plinth, Seal } from '../components/art'

/** IconSync's drawing, as a path of the picture, so the pop around it keeps its middle. */
export const SYNC =
  'M4 5.5429 4 4.25l-1 0c-0.55229 0 -1 0.44772 -1 1l0 3.5c0 0.55229 0.44772 1 1 1l1 0c0.55228 0 1 0.4477 1 1s-0.44772 1 -1 1l-1 0C1.34315 11.75 0 10.4069 0 8.75l0 -3.5C0 3.59315 1.34314 2.25 3 2.25l1 0L4 0.95711c0 -0.445452 0.53857 -0.668537 0.85355 -0.353555l2.2929 2.292895c0.19526 0.19526 0.19526 0.51184 0 0.70711l-2.2929 2.29289C4.53857 6.21143 4 5.98835 4 5.5429Zm6 6.2071 0 1.2929c0 0.4454 -0.53857 0.6685 -0.85355 0.3536l-2.2929 -2.2929c-0.19526 -0.1953 -0.19526 -0.5119 0 -0.7072l2.2929 -2.29284c0.31498 -0.31499 0.85355 -0.0919 0.85355 0.35355L10 9.75l1 0c0.5523 0 1 -0.44771 1 -1l0 -3.5c0 -0.55228 -0.4477 -1 -1 -1l-1 0c-0.55229 0 -1 -0.44771 -1 -1 0 -0.55228 0.44771 -1 1 -1l1 0c1.6569 0 3 1.34315 3 3l0 3.5c0 1.6569 -1.3431 3 -3 3l-1 0Z'

const PLUS = 'M150 22H162V35H175V47H162V60H150V47H137V35H150Z'
const ARROW = 'M100 84H120V72L142 92L120 112V100H100Z'

/** How far a travelling part sets out before its rest, in the picture's units. */
function reach(units: number): CSSProperties {
  return { '--travel-reach': `${units}px` } as CSSProperties
}

/** The line a parcel travels, dotted as GlimStone's travel lines are. */
export function TravelLine({ from, to, y }: { from: number; to: number; y: number }) {
  return (
    <path
      d={`M${from} ${y}H${to}`}
      strokeWidth="4"
      strokeLinecap="round"
      strokeDasharray="0.1 9"
      style={{ '--travel-dash': 9.1 } as CSSProperties}
      className="glim-travel-line glim-art-stroke-detail"
    />
  )
}

/** The drawing on step card 1, 2 or 3. */
export function StepPicture({ step }: { step: 1 | 2 | 3 }) {
  if (step === 1) {
    return (
      <svg viewBox="0 0 240 150" aria-hidden="true" data-step={step} className={`al-scene-pic ${ART}`}>
        <Part name="plinth">
          <Plinth x={88} bottom={136} width={136} />
          <Plinth x={196} bottom={136} width={56} />
        </Part>
        <Part name="cloud" layer={1}>
          <Kit name="cloud" x={86} y={92} width={136} />
        </Part>
        <Part name="server" layer={2}>
          <Kit name="server" x={196} y={92} width={56} />
        </Part>
        <Part name="add" layer={3}>
          <g className="glim-art-pop">
            <LitPath tone="accent" d={PLUS} box={[137, 22, 38, 38]} />
          </g>
        </Part>
        <Part name="mote" layer={4}>
          <Mote x={124} y={30} r={4.5} />
        </Part>
      </svg>
    )
  }
  if (step === 2) {
    return (
      <svg viewBox="0 0 240 150" aria-hidden="true" data-step={step} className={`al-scene-pic ${ART}`}>
        <Part name="plinth">
          <Plinth x={52} bottom={128} width={80} />
          <Plinth x={192} bottom={128} width={84} />
        </Part>
        <Part name="folder" layer={1}>
          <Kit name="folder" x={52} y={96} width={80} />
        </Part>
        <Part name="cloud" layer={2}>
          <Kit name="cloud" x={192} y={100} width={84} />
        </Part>
        <Part name="way" layer={3}>
          <rect className="glim-art-fill-stone-shade" x="88" y="88" width="68" height="8" rx="4" />
        </Part>
        <Part name="direction" layer={4}>
          <g className="glim-art-pop">
            <LitPath tone="accent" d={ARROW} box={[100, 72, 42, 40]} />
          </g>
        </Part>
        <Part name="mote" layer={5}>
          <Mote x={122} y={48} r={4} />
        </Part>
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 240 150" aria-hidden="true" data-step={step} className={`al-scene-pic glim-art glim-travel glim-art-scene`}>
      <Part name="way" layer={1}>
        <TravelLine from={100} to={146} y={92} />
      </Part>
      <Part name="computer" layer={2}>
        <Kit name="computer" x={52} y={86} width={88} />
        <Lit tone="accent" shape={{ x: 28, y: 60, width: 20, height: 26, rx: 4 }} />
        <rect className="glim-art-fill-cut" x="32" y="67" width="10" height="3" rx="1.5" />
        <rect className="glim-art-fill-cut" x="32" y="73" width="12" height="3" rx="1.5" />
        <Lit tone="accent" shape={{ x: 54, y: 60, width: 20, height: 26, rx: 4 }} />
        <rect className="glim-art-fill-cut" x="58" y="67" width="10" height="3" rx="1.5" />
        <rect className="glim-art-fill-cut" x="58" y="73" width="12" height="3" rx="1.5" />
      </Part>
      <g className="glim-travel-station">
        <Part name="cloud" layer={3}>
          <Plinth x={192} bottom={124} width={86} />
          <Kit name="cloud" x={192} y={95} width={86} />
          <circle cx="192" cy="95" r="36" strokeWidth="3" className="glim-travel-ring" />
        </Part>
      </g>
      <Part name="sync" layer={4}>
        <g className="glim-art-pop">
          <Lit tone="accent" shape={{ cx: 123, cy: 58, r: 14 }} />
          <path className="glim-art-fill-deep" transform="translate(114.6 49.6) scale(1.2)" fillRule="evenodd" d={SYNC} />
        </g>
      </Part>
      <Part name="sheet" layer={5}>
        <g className="glim-travel-parcel" style={reach(44)}>
          <Kit name="sheet" x={144} y={92} width={16} />
        </g>
      </Part>
      <Seal x={220} y={62} r={13} layer={6} />
    </svg>
  )
}
