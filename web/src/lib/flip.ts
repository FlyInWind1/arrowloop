import { actionLanes, type Lanes } from './actionLanes.ts'

type Side = 'left' | 'right'
type Planned = {
  path: string
  kind: string
  from?: string
  to?: string
  side?: string
  reason?: { code: string; vars?: Record<string, string> }
  left?: unknown
  right?: unknown
}

// The changes the engine can turn around (plan.Action.Flipped). A conflict has
// no direction of its own, and a one-way job's rewrites carry other reasons.
const turnable: Record<string, string[]> = {
  copy: ['newOnSide', 'changedOnSide', 'restoredOnSide'],
  delete: ['deletedOnSide'],
  move: ['renamedOnSide'],
}

const other = (s: Side): Side => (s === 'left' ? 'right' : 'left')

export function canFlip(action: Planned): boolean {
  const side = action.reason?.vars?.side
  return (side === 'left' || side === 'right') && !!turnable[action.kind]?.includes(action.reason?.code ?? '')
}

/** The side whose state a row carries over as planned, which is where the change happened. */
export function winner(action: Planned): Side {
  return action.reason?.vars?.side === 'right' ? 'right' : 'left'
}

/**
 * What a turned row does that the arrow alone does not say: a file that goes
 * to the trash, or one that comes back, and on which side.
 */
export function flipEffect(action: Planned): { effect: 'trash' | 'restore'; side: Side } | undefined {
  const code = action.reason?.code
  if (code === 'newOnSide' || code === 'restoredOnSide') return { effect: 'trash', side: winner(action) }
  if (code === 'deletedOnSide') return { effect: 'restore', side: winner(action) }
  return undefined
}

/** The row as the engine runs it once turned around, for its badge and its way. */
export function turned<A extends Planned>(action: A): A {
  const side = winner(action)
  switch (action.kind) {
    case 'copy':
      if (flipEffect(action)) return { ...action, kind: 'delete', from: undefined, to: side } as A
      return { ...action, from: action.to, to: action.from } as A
    case 'delete':
      return { ...action, kind: 'copy', from: other(side), to: side } as A
    case 'move':
      return { ...action, from: action.to, to: action.from, side } as A
  }
  return action
}

/**
 * The two columns of a turned row: the marks stay where the changes happened,
 * and the arrow and what the run does follow the turned way, so a side that
 * loses a new file or gets a deleted one back says so.
 */
export function flippedLanes(action: Planned): Lanes {
  const way = actionLanes(turned(action))
  const lanes: Lanes = { ...actionLanes(action), arrow: way.arrow, due: way.due }
  const effect = flipEffect(action)
  if (effect) lanes.due = effect.effect === 'trash' ? 'trash' : 'restore'
  return lanes
}

/**
 * The rows turned so that `side` wins on every row still switched on. A row
 * that already goes that way is turned back if it was turned, and a row that
 * is switched off keeps whatever it had.
 */
export function allTo(actions: Planned[], side: Side, flipped: Set<string>, off: Set<string>): Set<string> {
  const next = new Set(flipped)
  for (const a of actions) {
    if (!canFlip(a) || off.has(a.path)) continue
    if (winner(a) === side) next.delete(a.path)
    else next.add(a.path)
  }
  return next
}
