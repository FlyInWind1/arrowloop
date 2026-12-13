// The pictures of an empty card, drawn as GlimStone draws its empty pictures:
// one thing from the front on its plinth, a yellow plus or mark that drifts on
// once it has landed, and round sparks that circle. A plus stands where the
// card's way out is adding something. They sit in the empty state's picture
// slot (.glim-empty-art) and stay quiet otherwise.
import type { ReactNode } from 'react'

import { ART, Kit, Lit, LitPath, Mote, Part, Plinth } from './art'

export type EmptyKind =
  | 'anomalies'
  | 'cloud'
  | 'conflicts'
  | 'drives'
  | 'history'
  | 'instances'
  | 'jobs'
  | 'lists'
  | 'log'
  | 'notify'
  | 'preview'
  | 'protocol'
  | 'shares'
  | 'storage'
  | 'trash'
  | 'vpn'

/** A plus 26 units across with arms 9 wide, by its middle, as GlimStone's empty server has it. */
function Plus({ x, y }: { x: number; y: number }) {
  const d = `M${x - 4.5} ${y - 13}H${x + 4.5}V${y - 4.5}H${x + 13}V${y + 4.5}H${x + 4.5}V${y + 13}H${x - 4.5}V${y + 4.5}H${x - 13}V${y - 4.5}H${x - 4.5}Z`
  return (
    <g className="glim-art-pop glim-art-idle">
      <LitPath tone="accent" d={d} box={[x - 13, y - 13, 26, 26]} />
    </g>
  )
}

/** A sheet of paper by its middle, its lines left to the caller. */
function Sheet({ x, y, width }: { x: number; y: number; width: number }) {
  return <Kit name="sheet" only={['sheet-body']} x={x} y={y} width={width} />
}

/** Rows of text on a sheet, as rounded bars of the detail colour. */
function Lines({ x, y, widths, gap = 14 }: { x: number; y: number; widths: number[]; gap?: number }) {
  return widths.map((w, k) => <rect key={k} className="glim-art-fill-detail" x={x} y={y + k * gap} width={w} height="6" rx="3" />)
}

/** A plug on the end of its cable, out of any socket. */
function Plug({ from, x, y }: { from: number; x: number; y: number }) {
  return (
    <>
      <path d={`M${from} ${y}H${x + 4}`} strokeWidth="6" strokeLinecap="round" fill="none" className="glim-art-stroke-stone-shade" />
      <Lit tone="stone" shape={{ x, y: y - 12, width: 22, height: 24, rx: 6 }} />
      <rect className="glim-art-fill-detail" x={x + 22} y={y - 8} width="9" height="5" rx="2.5" />
      <rect className="glim-art-fill-detail" x={x + 22} y={y + 3} width="9" height="5" rx="2.5" />
    </>
  )
}

interface Drawing {
  /** The plinth, then the thing itself, then its details. */
  ground: ReactNode
  body: ReactNode
  detail?: ReactNode
  /** Where the plus stands, for a card whose way out is adding something. */
  plus?: [number, number]
  /** A yellow part of the thing that pops and drifts, in place of the plus. */
  mark?: ReactNode
  /** The sparks, one beside the plus or the mark, a pair where the thing stands alone. */
  motes: [number, number][]
}

const DRAWINGS: Record<EmptyKind, Drawing> = {
  cloud: {
    ground: <Plinth x={100} bottom={132} width={140} />,
    body: <Kit name="cloud" only={['cloud-body']} x={100} y={84} width={140} />,
    detail: (
      <>
        <rect className="glim-art-fill-deep" x="54" y="99" width="96" height="18" rx="9" />
        <rect className="glim-art-fill-detail" x="66" y="105" width="22" height="6" rx="3" />
      </>
    ),
    plus: [160, 34],
    motes: [[174, 54]],
  },
  storage: {
    ground: <Plinth x={100} bottom={133} width={104} />,
    body: <Kit name="bucket" x={100} y={78} width={104} />,
    plus: [154, 30],
    motes: [[174, 50]],
  },
  protocol: {
    ground: <Plinth x={92} bottom={134} width={120} />,
    body: <Kit name="server" only={['server-body', 'server-bays']} x={78} y={82} width={68} />,
    detail: <Plug from={112} x={146} y={104} />,
    plus: [134, 28],
    motes: [[154, 48]],
  },
  jobs: {
    ground: <Plinth x={98} bottom={134} width={150} />,
    body: <Kit name="cloud" x={132} y={88} width={104} />,
    detail: <Kit name="folder" x={74} y={98} width={96} />,
    plus: [166, 30],
    motes: [[176, 50]],
  },
  history: {
    ground: <Plinth x={94} bottom={134} width={88} />,
    body: <Sheet x={90} y={76} width={88} />,
    detail: <Lines x={62} y={46} widths={[34, 48, 40, 48, 26]} />,
    mark: (
      <>
        <Lit tone="accent" shape={{ cx: 136, cy: 106, r: 21 }} />
        <path d="M136 94V106H146" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" fill="none" className="glim-art-stroke-deep" />
      </>
    ),
    motes: [[166, 70]],
  },
  instances: {
    ground: <Plinth x={84} bottom={134} width={100} />,
    body: <Kit name="computer" x={80} y={80} width={110} />,
    detail: <Plug from={136} x={150} y={100} />,
    motes: [[164, 42], [176, 72]],
  },
  anomalies: {
    ground: <Plinth x={90} bottom={134} width={88} />,
    body: <Sheet x={86} y={76} width={88} />,
    detail: <path d="M58 104L74 90L90 98L108 74" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none" className="glim-art-stroke-detail" />,
    mark: (
      <>
        <LitPath tone="accent" d="M148.24 103.76L170.24 125.76L161.76 134.24L139.76 112.24Z" box={[139.76, 103.76, 30.5, 30.5]} />
        <circle cx="128" cy="92" r="25.5" className="glim-art-fill-detail" />
        <circle cx="128" cy="92" r="16.5" className="glim-art-fill-deep" />
      </>
    ),
    motes: [[164, 52]],
  },
  conflicts: {
    ground: <Plinth x={102} bottom={134} width={124} />,
    body: <Sheet x={80} y={80} width={78} />,
    detail: (
      <>
        <Sheet x={124} y={84} width={78} />
        <Lines x={100} y={58} widths={[30, 42, 36, 42]} />
      </>
    ),
    motes: [[170, 30], [34, 36]],
  },
  preview: {
    ground: <Plinth x={92} bottom={134} width={84} />,
    body: <Sheet x={86} y={76} width={84} />,
    detail: <Lines x={60} y={44} widths={[30, 44, 38]} />,
    mark: <Kit name="eye" x={130} y={106} width={80} />,
    motes: [[166, 62]],
  },
  trash: {
    ground: <Plinth x={100} bottom={136} width={92} />,
    body: <Kit name="bin" x={100} y={80} width={90} />,
    motes: [[154, 34], [42, 50]],
  },
  lists: {
    ground: <Plinth x={94} bottom={134} width={88} />,
    body: <Sheet x={90} y={76} width={88} />,
    detail: (
      <>
        {[0, 1, 2, 3, 4].map((k) => (
          <circle key={k} className="glim-art-fill-accent" cx="66" cy={50 + k * 15} r="3.5" />
        ))}
        <Lines x={76} y={47} widths={[34, 40, 28, 40, 22]} gap={15} />
      </>
    ),
    plus: [150, 32],
    motes: [[170, 52]],
  },
  notify: {
    ground: <Plinth x={100} bottom={140} width={96} />,
    body: (
      <>
        <circle className="glim-art-fill-detail" cx="100" cy="22" r="6" />
        <LitPath tone="stone" d="M100 24Q70 24 68 64L64 98Q60 108 52 110H148Q140 108 136 98L132 64Q130 24 100 24Z" box={[52, 24, 96, 86]} />
        <Lit tone="stone" shape={{ x: 46, y: 106, width: 108, height: 12, rx: 6 }} />
      </>
    ),
    mark: <Lit tone="accent" shape={{ cx: 100, cy: 126, r: 9 }} />,
    motes: [[150, 34]],
  },
  shares: {
    ground: <Plinth x={96} bottom={134} width={110} />,
    body: <Kit name="folder" x={96} y={92} width={110} />,
    plus: [158, 34],
    motes: [[174, 56]],
  },
  log: {
    ground: <Plinth x={100} bottom={134} width={88} />,
    body: <Sheet x={96} y={76} width={88} />,
    detail: (
      <>
        <rect className="glim-art-fill-accent" x="68" y="34" width="30" height="7" rx="3.5" />
        <Lines x={68} y={52} widths={[48, 40, 50, 34, 44]} gap={13} />
      </>
    ),
    motes: [[158, 36], [38, 44]],
  },
  vpn: {
    ground: <Plinth x={100} bottom={138} width={96} />,
    body: <LitPath tone="stone" d="M100 22L148 38V76Q148 114 100 134Q52 114 52 76V38Z" box={[52, 22, 96, 112]} />,
    detail: (
      <>
        <circle className="glim-art-fill-deep" cx="100" cy="70" r="11" />
        <rect className="glim-art-fill-deep" x="95" y="72" width="10" height="26" rx="5" />
      </>
    ),
    plus: [158, 32],
    motes: [[174, 54]],
  },
  drives: {
    ground: <Plinth x={100} bottom={134} width={136} />,
    body: <Lit tone="stone" shape={{ x: 34, y: 62, width: 132, height: 70, rx: 14 }} />,
    detail: (
      <>
        <rect className="glim-art-fill-deep" x="50" y="82" width="74" height="16" rx="8" />
        <rect className="glim-art-fill-detail" x="58" y="87" width="28" height="6" rx="3" />
        <circle className="glim-art-fill-detail" cx="146" cy="90" r="6" />
        <rect className="glim-art-fill-detail" x="50" y="110" width="100" height="6" rx="3" />
      </>
    ),
    plus: [162, 40],
    motes: [[176, 18]],
  },
}

/** Every kind, for the pictures' own checks. */
export const EMPTY_KINDS = Object.keys(DRAWINGS) as EmptyKind[]

/** The picture of a card with nothing in it yet. */
export function EmptyPicture({ kind }: { kind: EmptyKind }) {
  const { ground, body, detail, plus, mark, motes } = DRAWINGS[kind]
  return (
    <svg viewBox="0 0 200 150" aria-hidden="true" className={`al-empty-pic ${ART}`}>
      <Part name="plinth">{ground}</Part>
      <Part name="body" layer={1}>
        {body}
      </Part>
      {detail && (
        <Part name="detail" layer={2}>
          {detail}
        </Part>
      )}
      {(plus || mark) && (
        <Part name={plus ? 'add' : 'mark'} layer={3}>
          {plus ? <Plus x={plus[0]} y={plus[1]} /> : <g className="glim-art-pop glim-art-idle">{mark}</g>}
        </Part>
      )}
      {motes.map(([x, y], k) => (
        <Part key={k} name="mote" layer={4 + 2 * k}>
          <Mote x={x} y={y} r={k ? 3.5 : 4.5} />
        </Part>
      ))}
    </svg>
  )
}
