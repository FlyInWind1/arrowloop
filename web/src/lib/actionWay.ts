type Planned = { kind: string; from?: string; to?: string; side?: string }

export type KindKey = 'kind.copy' | 'kind.move' | 'kind.rename' | 'kind.delete' | 'kind.mkdir' | 'kind.rmdir' | 'kind.conflict'

/**
 * The heading a planned change goes under. A move that stays in its folder
 * only changes the name, and people call that renaming.
 */
export function kindKey(action: Planned): KindKey {
  switch (action.kind) {
    case 'copy':
      return 'kind.copy'
    case 'move':
      return folder(action.from) === folder(action.to) ? 'kind.rename' : 'kind.move'
    case 'relocate':
      return 'kind.move'
    case 'trash':
    case 'delete':
      return 'kind.delete'
    case 'mkdir':
      return 'kind.mkdir'
    case 'rmdir':
      return 'kind.rmdir'
    default:
      return 'kind.conflict'
  }
}

/**
 * Where a planned change happens, with `side` naming "left" and "right": both
 * sides for a copy, the side and the two names for a move, the one side for
 * the rest.
 */
export function actionWay(action: Planned, side: (s: string) => string): string {
  if (action.kind === 'copy' || action.kind === 'relocate') {
    return `${side(action.from ?? '')} → ${side(action.to ?? '')}`
  }
  if (action.kind === 'move') {
    const rename = kindKey(action) === 'kind.rename'
    const from = rename ? base(action.from) : action.from
    const to = rename ? base(action.to) : action.to
    const way = `${from} → ${to}`
    return action.side ? `${side(action.side)}: ${way}` : way
  }
  return action.to ? side(action.to) : ''
}

function folder(path = ''): string {
  return path.slice(0, Math.max(path.lastIndexOf('/'), 0))
}

function base(path = ''): string {
  return path.slice(path.lastIndexOf('/') + 1)
}
