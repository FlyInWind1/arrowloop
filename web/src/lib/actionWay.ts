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
 * The two names a move goes between, which the side columns cannot show: only
 * the names for a rename, the paths for a move into another folder, and
 * nothing for a change that keeps its name.
 */
export function moveWay(action: Planned): string {
  if (action.kind !== 'move') return ''
  if (kindKey(action) === 'kind.rename') return `${base(action.from)} → ${base(action.to)}`
  return `${action.from} → ${action.to}`
}

function folder(path = ''): string {
  return path.slice(0, Math.max(path.lastIndexOf('/'), 0))
}

function base(path = ''): string {
  return path.slice(path.lastIndexOf('/') + 1)
}
