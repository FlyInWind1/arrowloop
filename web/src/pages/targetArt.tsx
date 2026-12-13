// The pictures of an empty target card, drawn as GlimStone draws its empty
// pictures: one thing from the front on its plinth, and a yellow plus and
// mote that drift on once they have landed. They sit in the empty state's
// picture slot (.glim-empty-art) and stay quiet otherwise.
import { ART, Kit, Lit, LitPath, Mote, Part, Plinth } from '../components/art'

export type TargetGroup = 'cloud' | 'storage' | 'protocol'

/** Where the plus that offers the first target stands, by its middle. */
const PLUS_AT: Record<TargetGroup, [number, number]> = { cloud: [160, 34], storage: [154, 30], protocol: [134, 28] }

/** A plus 26 units across, with arms 9 wide, as GlimStone's empty server has it. */
function plus(x: number, y: number): string {
  return `M${x - 4.5} ${y - 13}H${x + 4.5}V${y - 4.5}H${x + 13}V${y + 4.5}H${x + 4.5}V${y + 13}H${x - 4.5}V${y + 4.5}H${x - 13}V${y - 4.5}H${x - 4.5}Z`
}

/** The picture of a target card with nothing in it yet: a cloud, a bucket, or a server with its plug out. */
export function TargetPicture({ group }: { group: TargetGroup }) {
  return (
    <svg viewBox="0 0 200 150" aria-hidden="true" className={ART}>
      {group === 'cloud' && (
        <>
          <Part name="plinth">
            <Plinth x={100} bottom={132} width={140} />
          </Part>
          <Part name="cloud" layer={1}>
            <Kit name="cloud" only={['cloud-body']} x={100} y={84} width={140} />
          </Part>
          <Part name="slot" layer={2}>
            <rect className="glim-art-fill-deep" x="54" y="99" width="96" height="18" rx="9" />
            <rect className="glim-art-fill-detail" x="66" y="105" width="22" height="6" rx="3" />
          </Part>
        </>
      )}
      {group === 'storage' && (
        <>
          <Part name="plinth">
            <Plinth x={100} bottom={133} width={104} />
          </Part>
          <Part name="bucket" layer={1}>
            <Kit name="bucket" x={100} y={78} width={104} />
          </Part>
        </>
      )}
      {group === 'protocol' && (
        <>
          <Part name="plinth">
            <Plinth x={92} bottom={134} width={120} />
          </Part>
          <Part name="server" layer={1}>
            <Kit name="server" only={['server-body', 'server-bays']} x={78} y={82} width={68} />
          </Part>
          <Part name="plug" layer={2}>
            <path d="M112 104H150" strokeWidth="6" strokeLinecap="round" fill="none" className="glim-art-stroke-stone-shade" />
            <Lit tone="stone" shape={{ x: 146, y: 92, width: 22, height: 24, rx: 6 }} />
            <rect className="glim-art-fill-detail" x="168" y="96" width="9" height="5" rx="2.5" />
            <rect className="glim-art-fill-detail" x="168" y="107" width="9" height="5" rx="2.5" />
          </Part>
        </>
      )}
      <Part name="add" layer={3}>
        <g className="glim-art-pop glim-art-idle">
          <LitPath tone="accent" d={plus(PLUS_AT[group][0], PLUS_AT[group][1])} box={[PLUS_AT[group][0] - 13, PLUS_AT[group][1] - 13, 26, 26]} />
        </g>
      </Part>
      <Part name="mote" layer={4}>
        <Mote x={PLUS_AT[group][0] + 20} y={PLUS_AT[group][1] + 20} r={4.5} />
      </Part>
    </svg>
  )
}
