type Side = 'left' | 'right'
type Planned = { kind: string; from?: string; to?: string; side?: string; reason?: { code: string; vars?: Record<string, string> } }

/**
 * What happened to a file on one side since both sides last agreed, or, on a
 * row turned around, that the side loses a new file or gets a deleted one back.
 */
export type Mark = 'new' | 'changed' | 'deleted' | 'renamed' | 'trash' | 'restored'

/** The way a change goes between the two columns, or a conflict nobody has decided. */
export type Arrow = 'toRight' | 'toLeft' | 'conflict'

export type Lanes = { left?: Mark; right?: Mark; arrow: Arrow }

const marks: Record<string, Mark> = {
  newOnSide: 'new',
  changedOnSide: 'changed',
  deletedOnSide: 'deleted',
  renamedOnSide: 'renamed',
  dirNewOnSide: 'new',
  dirRemovedOnSide: 'deleted',
}

const other = (s: string): Side => (s === 'left' ? 'right' : 'left')
const toward = (s?: string): Arrow => (s === 'left' ? 'toLeft' : 'toRight')

/**
 * A planned change as two columns, one per side, with the arrow between them,
 * the way a two-way sync tool lays out its review. The marks come from the
 * engine's reason, so a side the reason says nothing about stays blank.
 */
export function actionLanes(action: Planned): Lanes {
  const lanes: Lanes = { arrow: arrowOf(action) }
  const code = action.reason?.code ?? ''
  const side = action.reason?.vars?.side
  if (code === 'changedBoth') {
    lanes.left = lanes.right = 'changed'
  } else if (code === 'appearedDiffer') {
    lanes.left = lanes.right = 'new'
  } else if (code === 'restoredOnSide' && side) {
    lanes[side as Side] = 'changed'
    lanes[other(side)] = 'deleted'
  } else if (marks[code] && side) {
    lanes[side as Side] = marks[code]
  }
  return lanes
}

function arrowOf(action: Planned): Arrow {
  switch (action.kind) {
    case 'conflict':
      return 'conflict'
    case 'copy':
    case 'relocate':
      return toward(action.to)
    case 'move':
      return toward(action.side)
    default:
      return toward(action.to)
  }
}

/** The words for the marks, as keys both apps translate. */
export const markKey = {
  new: 'lane.new',
  changed: 'lane.changed',
  deleted: 'lane.deleted',
  renamed: 'lane.renamed',
  trash: 'lane.trash',
  restored: 'lane.restored',
} as const

export const arrowGlyph: Record<Arrow, string> = { toRight: '→', toLeft: '←', conflict: '?' }

/**
 * The two columns folded into one line for a screen too narrow for them:
 * the sides keep their places and each mark sits beside its own side.
 */
export function laneLine(lanes: Lanes, side: (s: Side) => string, word: (m: Mark) => string): string {
  const named = (s: Side) => (lanes[s] ? `${side(s)} (${word(lanes[s])})` : side(s))
  return `${named('left')} ${arrowGlyph[lanes.arrow]} ${named('right')}`
}
