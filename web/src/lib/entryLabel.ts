import type { TranslationKey } from './i18n.data'
import { reasonText, type Spelling } from './reasonText.ts'
import { labelledSide, targetLabel } from './targetLabels.ts'

// Only the fields read here, and not the api module's types or React, so the
// phone app can share this file: its build installs neither the web's
// packages nor the web's Vite-only i18n loader.
export type Job = { name: string; left: string; right: string }
export type Drive = { id: string; label: string }
type Entry = { Kind: string; Side: string; Note?: string; Path?: string; Code?: string; Vars?: Record<string, string> }

/**
 * What one side of a job is: a folder on this device, a registered drive, or
 * a target named before the colon, such as a cloud or a server. A folder is
 * named by its last segment, which is what tells two folders on one device
 * apart.
 */
export type Place = { kind: 'device' | 'drive' | 'target'; name: string }

const DRIVE = 'volume:'

// Two letters at least, so a Windows drive letter stays a local path.
const TARGET = /^([^:/\\]{2,}):/

export function placeOf(path: string, drives: Drive[]): Place {
  if (path.startsWith(DRIVE)) {
    const id = path.slice(DRIVE.length).split('/')[0] ?? ''
    return { kind: 'drive', name: drives.find((d) => d.id === id)?.label || id }
  }
  const target = TARGET.exec(path)
  if (target) return { kind: 'target', name: targetLabel(target[1]!) }
  const trimmed = path.replace(/[\\/]+$/, '')
  return { kind: 'device', name: trimmed.split(/[\\/]/).pop() || trimmed }
}

/**
 * The name of a phone's storage root, whose last folder, "0" or a card's id
 * such as "1A2B-3C4D", says nothing to a person. Null for any other side.
 */
export function storageRoot(path: string): TranslationKey | null {
  const trimmed = path.replace(/\/+$/, '')
  if (/^\/storage\/emulated\/\d+$/.test(trimmed)) return 'place.internalStorage'
  if (/^\/storage\/[0-9A-F]{4}-[0-9A-F]{4}$/i.test(trimmed)) return 'place.sdCard'
  return null
}

/**
 * Both sides of a job as places that can be told apart. Two folders called
 * Musik go by as many of their parent folders as it takes, "Handy/Musik" and
 * "Ablage/Musik", and two sides on one target or drive add the folder there.
 */
export function placesOf(job: Job, drives: Drive[], t: T): [Place, Place] {
  const named = (path: string): Place => {
    const root = storageRoot(path)
    return root ? { kind: 'device', name: t(root) } : placeOf(path, drives)
  }
  const left = named(job.left)
  const right = named(job.right)
  if (left.name !== right.name) return [left, right]
  const a = folders(job.left)
  const b = folders(job.right)
  for (let n = 1; n <= Math.max(a.length, b.length); n++) {
    const x = a.slice(-n).join('/')
    const y = b.slice(-n).join('/')
    if (x !== y) return [narrowed(left, x), narrowed(right, y)]
  }
  return [left, right]
}

/** The folders of a side's path, without the target or drive in front. */
function folders(path: string): string[] {
  const rest = path.startsWith(DRIVE)
    ? path.slice(DRIVE.length).split('/').slice(1).join('/')
    : path.replace(TARGET, '')
  return rest.split(/[\\/]+/).filter(Boolean)
}

/** A place narrowed to a folder in it. A device folder is named by its folders alone. */
function narrowed(place: Place, folder: string): Place {
  if (!folder) return place
  return { kind: place.kind, name: place.kind === 'device' ? folder : `${place.name}/${folder}` }
}

/** The kinds in their plain words, for an entry whose sides are not known. */
const PLAIN: Record<string, TranslationKey> = {
  copy: 'entry.copy',
  move: 'entry.move',
  trash: 'entry.trash',
  // An older engine's word for a trash.
  delete: 'entry.trash',
  conflict: 'entry.conflict',
  mkdir: 'entry.mkdir',
  rmdir: 'entry.rmdir',
  skip: 'entry.skip',
  record: 'entry.record',
  unverified: 'entry.unverified',
  error: 'entry.failed',
  // A file the source lost between the scan and the copy (internal/apply's NoteVanished).
  vanished: 'entry.fileVanished',
  // A file written to while it was copied, before it counts as left
  // (internal/apply's KindChanging).
  changing: 'entry.changing',
  // Lines about the run itself, whose notes say what happened: its
  // connection to a side (internal/apply's KindConnection), how each side was
  // listed and how the comparison went (internal/history's ListKind and
  // CompareKind), and the check after the run (internal/engine's KindCheck).
  connection: 'entry.connection',
  list: 'entry.list',
  compare: 'entry.compare',
  check: 'entry.check',
}

const RUN_KINDS = new Set(['connection', 'list', 'compare', 'check'])

/** Whether a line is about the run itself rather than about something it did to a file. */
export function runLine(e: Pick<Entry, 'Kind'>): boolean {
  return RUN_KINDS.has(e.Kind)
}

/**
 * The words the engine writes as the note on ordinary work, which the label
 * already says (internal/apply's Note constants and plan.Resolution).
 */
const REPLACED = 'replaced'
const RELOCATED = 'relocated'
const BIN = 'bin'
const SAID = new Set([REPLACED, RELOCATED, BIN, 'keep both', 'keep left', 'keep right'])

/**
 * The notes on a skip for a folder a side could not read, which the run left
 * alone on both sides (internal/apply's NoteUnreadable and NoteVanished), and
 * their labels.
 */
const UNREAD = new Map<string, { plain: TranslationKey; local: TranslationKey; in: TranslationKey }>([
  ['unreadable', { plain: 'entry.unreadable', local: 'entry.unreadableLocal', in: 'entry.unreadableIn' }],
  ['vanished', { plain: 'entry.vanished', local: 'entry.vanishedLocal', in: 'entry.vanishedIn' }],
])

/** Whether an entry is a folder the run left alone because a side could not read it. */
export function unreadFolder(e: Entry): boolean {
  return e.Kind === 'skip' && UNREAD.has(e.Note ?? '')
}

type T = (key: TranslationKey, vars?: Record<string, string | number>) => string

/** A kind in its plain word, or null for one this build does not know. */
export function plainKey(kind: string): TranslationKey | null {
  return PLAIN[kind] ?? null
}

/**
 * Whether a run's removed files went to a trash, since a job without one
 * deletes outright. The lines say so, and where none is at hand the run does.
 */
export function binned(entries: Pick<Entry, 'Note'>[], run?: { NoTrash?: boolean } | null): boolean {
  if (entries.length === 0 && run) return !run.NoTrash
  return entries.some((e) => e.Note === BIN)
}

/** The heading over a run's files of one kind. */
export function groupWord(t: T, kind: string, entries: Pick<Entry, 'Note'>[], run?: { NoTrash?: boolean } | null): string {
  if (PLAIN[kind] === 'entry.trash') {
    return t(binned(entries, run) ? 'entry.binned' : 'entry.deleted')
  }
  const key = plainKey(kind)
  return key ? t(key) : kind
}

/** The folder a path sits in, which a rename keeps and a move changes. */
function folderOf(path: string): string {
  const at = path.lastIndexOf('/')
  return at === -1 ? '' : path.slice(0, at)
}

/**
 * What happened to one file, said the way somebody checking on a sync asks:
 * uploaded to which cloud, deleted where. The side on an entry is the one
 * written to. A skip with a side is a step that failed there, or a folder
 * that side could not read; one without is a file that was postponed or left
 * alone, and keeps its plain word.
 *
 * The note refines it where the engine wrote one: a copy over a file that was
 * there, a rename rather than a move, a file that left for the other side, a
 * deletion into the bin. An entry from before the engine wrote these keeps
 * the wording without them.
 */
export function entryLabel(t: T, e: Entry, job: Job | undefined, drives: Drive[]): string {
  const note = e.Note ?? ''
  const known = plainKey(e.Kind)
  const plain = known ? t(known) : e.Kind

  if (e.Kind === 'conflict') {
    if (note === 'keep left' || note === 'keep right') {
      if (!job) return plain
      const kept = placesOf(job, drives, t)[note === 'keep left' ? 0 : 1]
      return t('entry.conflictKept', { place: kept.name })
    }
    return t('entry.conflictBoth')
  }
  const unread = e.Kind === 'skip' ? UNREAD.get(note) : undefined
  if (!job || (e.Side !== 'left' && e.Side !== 'right')) return unread ? t(unread.plain) : plain
  const [left, right] = placesOf(job, drives, t)
  const [to, from] = e.Side === 'left' ? [left, right] : [right, left]
  // "Locally" only means something when the other side is somewhere else.
  const here = (local: TranslationKey, there: TranslationKey) =>
    to.kind === 'device' && from.kind !== 'device' ? t(local) : t(there, { place: to.name })

  switch (e.Kind) {
    case 'copy':
      if (note === REPLACED) return here('entry.replaceLocal', 'entry.replaceIn')
      if (to.kind === 'target' && from.kind !== 'target') return t('entry.upload', { place: to.name })
      if (from.kind === 'target' && to.kind !== 'target') return t('entry.download', { place: from.name })
      if (from.kind === 'drive' && to.kind === 'device') return t('entry.copyFrom', { place: from.name })
      return t('entry.copyTo', { place: to.name })
    case 'move':
      // The side is where the file left, and it went to the other one.
      if (note === RELOCATED) return t('entry.relocate', { place: from.name })
      if (note && e.Path !== undefined && folderOf(note) === folderOf(e.Path))
        return here('entry.renameLocal', 'entry.renameIn')
      return here('entry.moveLocal', 'entry.moveIn')
    case 'trash':
    case 'delete':
      if (note === BIN) return here('entry.binLocal', 'entry.binIn')
      return here('entry.trashLocal', 'entry.trashIn')
    case 'mkdir':
      return here('entry.mkdirLocal', 'entry.mkdirIn')
    case 'rmdir':
      return here('entry.rmdirLocal', 'entry.rmdirIn')
    case 'vanished':
      // The side is where the file was, and where it disappeared.
      return here('entry.fileVanishedLocal', 'entry.fileVanishedIn')
    case 'skip':
      if (unread) return here(unread.local, unread.in)
      if (to.kind === 'target' && from.kind !== 'target') return t('entry.uploadFailed')
      if (from.kind === 'target' && to.kind !== 'target') return t('entry.downloadFailed')
      return t('entry.failed')
    default:
      return plain
  }
}

/**
 * What is happening to a file while it is in transfer, said like a finished
 * copy in entryLabel: uploading to which cloud, downloading from where. `side`
 * is where it lands, and without it or the job there is only the verb.
 */
export function transferLabel(t: T, side: string | undefined, job: Job | undefined, drives: Drive[]): string {
  if (!job || (side !== 'left' && side !== 'right')) return t('entry.copying')
  const [left, right] = placesOf(job, drives, t)
  const [to, from] = side === 'left' ? [left, right] : [right, left]
  if (to.kind === 'target' && from.kind !== 'target') return t('entry.uploading', { place: to.name })
  if (from.kind === 'target' && to.kind !== 'target') return t('entry.downloading', { place: from.name })
  if (from.kind === 'drive' && to.kind === 'device') return t('entry.copyingFrom', { place: from.name })
  return t('entry.copyingTo', { place: to.name })
}

/**
 * What happened to one file, in a word and without where: for a list that
 * shows the full paths underneath, where naming the place again only gets in
 * the way. Kinds without such a word are labelled as entryLabel does.
 */
export function entryAction(t: T, e: Entry, job: Job | undefined, drives: Drive[]): string {
  const note = e.Note ?? ''
  switch (e.Kind) {
    case 'copy':
      if (note === REPLACED) return t('entry.replaced')
      return t('entry.copied')
    case 'move':
      if (note && note !== RELOCATED && e.Path !== undefined && folderOf(note) === folderOf(e.Path))
        return t('entry.renamed')
      return t('entry.moved')
    case 'trash':
    case 'delete':
      if (note === BIN) return t('entry.binned')
      return t('entry.deleted')
    case 'mkdir':
      return t('entry.folderMade')
    case 'rmdir':
      return t('entry.folderDeleted')
    default:
      return entryLabel(t, e, job, drives)
  }
}

/**
 * The note to show beside an entry, or null when the label has said it: a
 * skip's reason in the reader's language, and the name a renamed file had
 * before. An entry recorded before the engine kept a reason's code shows the
 * English sentence it was written with.
 */
export function entryNote(t: T, e: Entry, spell: Spelling): string | null {
  const note = e.Note ?? ''
  if (!note || SAID.has(note)) return null
  if (unreadFolder(e)) return t('entry.leftAlone')
  if (e.Kind === 'move') return t('entry.was', { path: note })
  if (e.Code) return reasonText(t, { code: e.Code, vars: e.Vars, text: note }, spell)
  return note
}

/**
 * Where a change took a file from and to, as full paths on the job's sides:
 * a copy's source and destination, a rename's old and new name, both copies
 * of a conflict. A change in one place, such as a deletion, has no `from`.
 * Null without the job, which a removed job no longer has.
 */
export function entryRoute(
  e: Entry,
  job: Job | undefined,
  drives: Drive[],
): { from?: string; to: string; both?: boolean } | null {
  const path = e.Path ?? ''
  if (!job || !path) return null
  const at = (root: string, p: string) => within(root, p, drives)
  if (e.Kind === 'conflict') return { from: at(job.left, path), to: at(job.right, path), both: true }
  if (e.Side !== 'left' && e.Side !== 'right') return null
  const side = e.Side === 'left' ? job.left : job.right
  const other = e.Side === 'left' ? job.right : job.left
  const note = e.Note ?? ''
  if (e.Kind === 'copy') return { from: at(other, path), to: at(side, path) }
  if (e.Kind === 'move') {
    // The side of a relocation is where the file left, as in entryLabel.
    if (note === RELOCATED) return { from: at(side, path), to: at(other, path) }
    if (note && !SAID.has(note)) return { from: at(side, note), to: at(side, path) }
  }
  return { to: at(side, path) }
}

type Hand = 'left' | 'right'

/**
 * Which way an entry took its file between the job's sides: across for a
 * copy, a file that left for the other side and a folder made to match, and
 * on one side for a deletion, a rename and a removed folder. Null for a skip,
 * a conflict and any entry without a side, whose label says all there is.
 */
export function entryWay(e: Entry): { from: Hand; to: Hand } | { on: Hand } | null {
  if (e.Side !== 'left' && e.Side !== 'right') return null
  const side: Hand = e.Side
  const other: Hand = side === 'left' ? 'right' : 'left'
  switch (e.Kind) {
    case 'copy':
    case 'mkdir':
      return { from: other, to: side }
    case 'move':
      // The side of a relocation is where the file left, as in entryLabel.
      return e.Note === RELOCATED ? { from: side, to: other } : { on: side }
    case 'trash':
    case 'delete':
    case 'rmdir':
      return { on: side }
    default:
      return null
  }
}

/**
 * A side as a person reads it: a drive by its label and the folder on it, as
 * "Backup/Photos", since its stored form starts with an identity nobody can
 * read, and a target by its label before the colon. Any other side is shown
 * as written.
 */
export function sideName(path: string, drives: Drive[]): string {
  if (!path.startsWith(DRIVE)) return labelledSide(path)
  const [id = '', ...rest] = path.slice(DRIVE.length).split('/')
  const label = drives.find((d) => d.id === id)?.label || id
  return [label, ...rest.filter(Boolean)].join('/')
}

/** The storage a phone's folder lies on: its own, or a card by its id. */
const STORAGE = /^\/storage\/(?:emulated\/\d+|[0-9A-F]{4}-[0-9A-F]{4})/i

/**
 * A side in two parts for a tile: the folder, and the drive, target or card
 * it lies on. A folder on this device has no place of its own, and a whole
 * target or drive reads as its root.
 */
export function sideParts(path: string, drives: Drive[], t: T): { folder: string; place: string | null } {
  const { kind, name } = placeOf(path, drives)
  if (kind !== 'device') return { folder: folders(path).join('/') || '/', place: name }
  const storage = STORAGE.exec(path)?.[0]
  const root = storage && storageRoot(storage)
  if (!root) return { folder: path, place: null }
  const folder = folders(path.slice(storage.length)).join('/')
  return { folder: folder || t(root), place: folder && root === 'place.sdCard' ? t(root) : null }
}

/**
 * A path inside one side, joined the way that side writes paths: backslashes
 * on a Windows folder, the target's own form after its colon, and a drive by
 * its label rather than its id.
 */
function within(root: string, path: string, drives: Drive[]): string {
  if (root.startsWith(DRIVE)) return `${sideName(root, drives)}/${path}`
  if (root.endsWith(':')) return labelledSide(root + path)
  if (TARGET.test(root)) return labelledSide(`${root.replace(/\/+$/, '')}/${path}`)
  if (/^[A-Za-z]:\\/.test(root) || (root.includes('\\') && !root.includes('/'))) {
    return `${root.replace(/\\+$/, '')}\\${path.replaceAll('/', '\\')}`
  }
  return `${root.replace(/\/+$/, '')}/${path}`
}
