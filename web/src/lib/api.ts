// The one place that talks to the engine. Every type here mirrors one the Go
// side defines.

/** Which way a job is allowed to write. */
import type { RelayUsage } from '@glimstone/core/relayCard'

import type { FindingListing, JobLearning } from './anomalies'
import type { FileCheck, FileCheckReport } from './fileCheck'
import type { AppKey } from './appKey'
import type { RunAtStart } from './atStart'
import type { RefusedCertificate } from './certificate'
import type { Comparison } from './compare'
import type { Failure } from './failure'
import type { ImportPlan } from './importPlan'
import type { JobGroup } from './jobGroups'
import type { Shared, SharedFolder } from './shares'
import type { RelayOnly } from './targetCheck'
import type { Channel, Notify } from './notify'
import type { VpnField, VpnState } from './vpn'

export type { Shared, SharedFolder }

export type Direction = 'both' | 'leftToRight' | 'rightToLeft'

/**
 * What a one-way job does beyond copying: what happens to files that leave the
 * source. The engine refuses anything but `sync` on a two-way job.
 */
export type Mode = 'sync' | 'mirror' | 'move' | 'once'

export type Job = {
  /** Stays with the job through a rename. An older engine sends none. */
  id?: string
  name: string
  left: string
  right: string
  direction: Direction
  schedule: string
  /** Whether it also reacts to changes as they happen; see jobView on the Go
   *  side for why this cannot be read out of the schedule. */
  watch: boolean
  disabled: boolean
  running: boolean
  /** Running, but still waiting for another job's run to finish first. An older engine does not say. */
  queued?: boolean
  lastSuccess: string | null
  /** When the schedule next reaches the job, if it has one and is not paused. */
  nextRun?: string
  /** Since when the job has waited for a drive or folder that is not there.
   *  It runs by itself once that is back. */
  away?: string
  /** Which of its network settings keeps the next run waiting on the network the phone is on. */
  held?: 'mobile' | 'roaming' | 'otherWifi' | 'unknownWifi'
  /** The last stored runs, newest first, at most fourteen. */
  recent: Run[]
  /** How many days old a file has to be before a one-way job sends it. */
  minAgeDays?: number
  /** Its shared include lists are all empty, so it takes no files. An older engine does not say. */
  includesNothing?: boolean
  /** The VPN of the settings the job's runs go through. */
  vpn?: string
  /** What it replaces or deletes is gone for good. */
  noTrash?: boolean
  /** The engine's own monthly check of its files, missing until one has begun. */
  check?: FileCheck
}

export type { Reason } from './i18n'
import type { Reason } from './i18n'
import { inDesktopWindow, watchDesktop } from './desk'
import type { FortressInfo, FortressLeft, FortressPermission, MemberStatus } from './fortress'
import type { Moving } from './inTransfer'
import type { Working } from './working'
import { at } from './base'
import { learnTargets } from './targetLabels'

/** What one side holds: its name there, its size and when it changed. */
export type SideVersion = { path: string; size: number; mod: string }

/** `relocate` copies a file to the other side and then removes it where it was, as a job in move mode does. */
export type ActionKind = 'copy' | 'relocate' | 'move' | 'delete' | 'conflict' | 'mkdir' | 'rmdir'

export type Action = {
  path: string
  kind: ActionKind
  from?: string
  to?: string
  /** Where a move renames the file. */
  side?: 'left' | 'right'
  reason: Reason
  left?: SideVersion
  right?: SideVersion
  /** The side a conflict goes to unless somebody picks, for a job that lets the newer version win. */
  resolve?: Resolution
}

/** A row as the preview listed it, which a run of ticked rows holds the fresh plan to. */
export type Shown = Pick<Action, 'kind' | 'from' | 'to'> & { versions?: Pick<Action, 'left' | 'right'> }

/** What to do with two versions of a file that disagree. */
export type Resolution = 'both' | 'left' | 'right'

/** One configured storage target. `name` is its id, which a job's side writes before the colon; `label` is what it is called. */
export type Remote = {
  name: string
  label?: string
  type: string
  /** The product behind the target and its logo, named by the engine from the
   *  target's settings (internal/remotes/identify.go). */
  provider?: string
  mark?: string
  settings: { key: string; value: string; secret: boolean }[]
}

/**
 * Files on one side whose content is identical. `wasted` and `scanned` cover
 * the whole walk, not just the groups that were sent.
 */
export type Duplicates = {
  job: string
  side: string
  groups: { hash: string; size: number; paths: string[]; wasted: number }[]
  /** What deleting the extra copies would return. */
  wasted: number
  scanned: number
  /** Candidates the target refused to hash, which leave the answer incomplete. */
  unhashable: number
}

/** Whether a target answers, in rclone's words and as a kind the page can say itself. */
/**
 * A test's verdict. hostKey is the fingerprint of the key an SFTP server was
 * held to, certificate the server certificate the test refused. With
 * hostKeyPin the test stopped before it signed in, until the settings name that
 * key.
 */
export type CheckAnswer = {
  ok: boolean
  /** A target a job reaches through its VPN, left unchecked while that VPN is off. */
  unchecked?: boolean
  /** A paired device that answers through the relay while no route carries its files. */
  relayOnly?: RelayOnly
  reason?: string
  failure?: Failure
  question?: SetupQuestion
  hostKey?: string
  hostKeyPin?: string
  certificate?: RefusedCertificate
}

/**
 * A choice rclone's own setup leaves to the person adding a target, such as
 * which of several drives a sign-in opens (internal/remotes/setup.go). One
 * without choices, such as a two-factor code, is typed in. The answer goes
 * back as the setting `name`.
 */
export type SetupQuestion = { name: string; choices: { value: string; help: string }[] }

/**
 * How full a target is. An absent figure means the target does not know, which
 * is normal for a bucket store and must not render like a figure of zero.
 */
export type Usage = {
  /** False when the backend has no way to answer, which is not an error. */
  supported: boolean
  total?: number
  used?: number
  free?: number
  trashed?: number
  other?: number
  /** Present only when the target was asked and refused. */
  reason?: string
}

/**
 * A product somebody is looking for, as opposed to the rclone backend that
 * speaks to it: Nextcloud, ownCloud and OpenCloud are three providers on one
 * `webdav` backend.
 */
export type Provider = {
  id: string
  /** The product's own name, which is not translated. */
  name: string
  backend: string
  /** Which of the three cards this belongs on. */
  group: 'cloud' | 'storage' | 'protocol' | 'layered'
  /** Written into the target without anybody being asked. */
  preset?: Record<string, string>
  /** The component name of its logo, absent where there is none. */
  mark?: string
  /** The pattern this product's address has to match, where that is not
   *  obvious. A shape rather than a sentence, so it needs no translation. */
  urlHint?: string
  /** The engine adds the WebDAV path, so the address from the browser will do. */
  addsPath?: boolean
  /**
   * How this product wants to be signed into. The screen writes one translated
   * sentence per style, and an unknown value is ignored rather than shown.
   */
  auth?: 'apppassword' | 'oauth' | 'apikey' | 'accesskey' | 'login' | 'logintoken'
  /** Where that credential is created, where there is one page to point at. */
  authUrl?: string
  /** What the product's own server assumes for a field left empty, such as Garage's region. */
  defaults?: Record<string, string>
}

export type Backend = {
  name: string
  description: string
  /** Reachable only with an OAuth token that has to be obtained outside this
   *  program, which the form has to say. */
  needsToken?: boolean
  /** A target can trust a server certificate no authority vouches for. */
  trustsCertificate?: boolean
  options: {
    name: string
    help: string
    required: boolean
    secret: boolean
    /**
     * Without this, the target will not work in practice. Separate from
     * `required`, which describes rclone's interactive setup: s3 marks none of
     * its options required.
     */
    essential?: boolean
    advanced: boolean
    /** rclone's name for the kind of value: bool for a yes or no, string, SizeSuffix and so on. */
    type?: string
    default: string
    examples?: { value: string; help: string }[]
  }[]
}

/** What a desktop window's own buttons do, and whether the program starts on its own. */
export type WindowSettings = {
  tray: boolean
  closeToTray: boolean
  minimiseToTray: boolean

  /**
   * Whether the program is registered to start with the session. Read back from
   * the operating system on every request, so the switch notices an entry that
   * was removed elsewhere.
   */
  startWithSystem: boolean

  /** Whether this system has an autostart mechanism at all. False means the
   *  switch is left out rather than drawn and inert. */
  canStartWithSystem: boolean

  /** Whether the app downloads a newer release in the background and starts it next time. */
  autoUpdate: boolean

  /** Whether the software centre keeps this copy current, as it does a Flatpak.
   *  The app then never replaces itself, and autoUpdate has nothing to do. */
  updatesFromStore: boolean

  /** Whether files another program holds open are copied without asking
   *  Windows for administrator rights in each run. Changing it asks once. */
  shadowAlways: boolean

  /** Whether this copy offers shadowAlways, which only the Windows app
   *  installed for all users does. */
  canShadowAlways: boolean

  /** Whether runs that start by themselves wait while the machine is on battery. */
  notOnBattery: boolean

  /** Whether they wait while Windows treats the connection as metered. */
  notOnMetered: boolean

  /** Whether the app can tell either, which only the Windows app does. */
  canHoldOnPower: boolean
}

/** Where the desktop app's own update stands; UpdateStatus in internal/web/window.go. */
export type DeskUpdate = {
  /** The version in place for the next start. */
  ready?: string
  busy: boolean
  /** How much of the download is in, -1 while that is unknown. */
  percent: number
  /** Why the last update started by hand did not happen. */
  failed?: string
  /** Names a reason the page says in the reader's language. */
  failedCode?: string
  /** The last update started by hand found no newer release. */
  current?: boolean
}

/** One registered drive, attached or not. */
/** A drive that could be marked, with the name the system shows for it. */
export type DriveCandidate = { mount: string; name?: string; marked: boolean }

export type Volume = {
  id: string
  label: string
  mount: string
  attached: boolean
  lastSeen: string | null
  path: string
}

export type Skip = { path: string; reason: Reason }

export type Plan = {
  actions: Action[]
  dirs: Action[]
  skipped: Skip[]
  /** Folders a side never lets the job open. No later run gets further, so they are not left for later. */
  passedOver: Skip[]
  unchanged: number
  agreed: number
  /** Files a one-way job keeps until they are old enough. An older engine does not say. */
  young?: number
  /** The job deletes only what is ticked here. An older engine does not say. */
  confirmDeletes?: boolean
}

/** One error from outside a run's files, with its secrets already left out by the engine. */
export type SystemLine = {
  ID: number
  /** The last time it came, for a line that came several times in a row. */
  At: string
  Source: 'rclone' | 'connection' | 'integration'
  Text: string
  Count: number
}

export type Run = {
  /** The row's own id, which is how its per-file entries are asked for. */
  ID: number
  Job: string
  Started: string
  Finished: string
  Copied: number
  Moved: number
  Trashed: number
  Conflicts: number
  /** The conflicts nobody chose a side for, so both versions stayed. An older engine does not say. */
  Undecided?: number
  DirsMade: number
  DirsRemoved: number
  Unchanged: number
  Skipped: number
  Err: string
  /** What kind of failure Err is, where the engine knows. */
  Failure?: Failure
  /** Somebody stopped the run, or the engine ended with it. It has no Err and did not finish. */
  Stopped?: boolean
  StopReason?: string
  /**
   * A run still going, listed only when asked for with `going`. Its id is
   * negative, its counts are what it has done so far and it has no end yet.
   */
  Running?: boolean
  /** The job had no trash, so the files it counts as Trashed are deleted for good. */
  NoTrash?: boolean
  /** What the files the run copied hold together. An older engine does not say. */
  Bytes?: number
}

/** A job's newest run, with how many runs the job started since the time asked for. */
export type LatestRun = Run & { Since: number }

/** A connected network share, as Windows Explorer lists it under "This PC". */
export type Share = {
  /** The drive it is mapped to, such as "Z:", when it has one. */
  letter?: string
  path: string
  host: string
  share: string
  user?: string
  domain?: string
}

/**
 * A job exactly as it stands in the configuration file. Unknown keys are
 * carried through, so a field this build does not understand survives an edit.
 */
export type RawJob = {
  /** Given by the engine and kept through a rename; the editor passes it on untouched. */
  id?: string
  name?: string
  left?: string
  right?: string
  state?: string
  schedule?: string
  direction?: Direction
  mode?: Mode
  disabled?: boolean
  watch?: boolean
  watchSettle?: string
  runAtStart?: RunAtStart
  quietPeriod?: string
  /** Keeps a file on the source of a one-way job until it is this many days old. */
  minAgeDays?: number
  keepVersions?: number
  emptyDirs?: boolean
  metadata?: boolean
  /** Keeps symlinks on local and SFTP sides as symlinks. */
  links?: boolean
  /** Names of shared lists whose patterns this job keeps out. */
  excludeSets?: string[]
  /** Names of shared lists whose patterns this job takes. */
  includeSets?: string[]
  /** Runs the whole comparison on the schedule and applies nothing. */
  reportOnly?: boolean
  /**
   * Delete outright instead of moving into the side's own trash. Spelled as the
   * negative, like the Go field, so a missing field keeps the trash.
   */
  noTrash?: boolean
  /** Settles a conflict for the version changed last; the other goes to the trash. */
  newerWins?: boolean
  /** Keeps a file the job may not read or write from failing a run when it is left twice in a row. */
  ignoreDenied?: boolean
  /** Lists both sides again after a run and carries what is still to do in one more pass. */
  checkAfterRun?: boolean
  /** How long a run waits for a lost connection before it stops, as a Go duration. */
  reconnectFor?: string
  exclude?: string[]
  /** Narrows the job to the files these patterns match; empty takes every file. */
  include?: string[]
  /** The job's brakes. Zero switches a brake off. */
  brakePercent?: number
  changePercent?: number
  /** A brake holds only a run that deletes or overwrites more files than this. */
  brakeFloor?: number
  /** Holds a run when a side lists nothing. Missing means on. */
  emptyGuard?: boolean
  /** Leaves every deletion until somebody ticks it in the preview. */
  confirmDeletes?: boolean
  /** Files copied at once. */
  transfers?: number
  /** How far apart two modification times may be and still count as the same, as a Go duration. */
  modWindow?: string
  /** What tells that a file changed. Missing means auto. */
  compareBy?: 'auto' | 'size' | 'content' | 'name'
  /**
   * Whether names that differ only in case are one file. Undefined asks the
   * two sides, since a Windows share mounted on Linux claims to tell case apart.
   */
  foldCase?: boolean
  /**
   * The VPN of the settings every connection of the job's runs goes through,
   * by its id. A file from before there could be several says true.
   */
  vpn?: string | true
  /** Keep the timed runs off mobile data and off a foreign network, where the engine runs on a phone. */
  noMobile?: boolean
  noRoaming?: boolean
  /** The only wifis the timed runs use. Missing means any. */
  wifis?: string[]
  /** Shell commands around every run. Only the file sets them; a save keeps them. */
  before?: string
  after?: string
  /** The id of the job that starts once a run of this one ends well. */
  then?: string
  /** The id of the group the job is listed in. */
  group?: string
  /** One of JOB_COLORS, for the job's row. */
  color?: string
  /** When the engine first saved the job, which the list can sort by. */
  created?: string
  [key: string]: unknown
}

/**
 * One thing a run did to one path. A conflict resolved by a scheduled run was
 * resolved on somebody's behalf, and this is the only place that says so.
 */
export type RunEntry = {
  Kind: string
  Side: string
  Path: string
  /**
   * An error's own words, which way a conflict went, or one of the words the
   * engine writes on ordinary work (internal/apply's Note constants). Often
   * empty; entryNote in lib/entryLabel.ts says what is shown.
   */
  Note: string
  /** How big the file was. Zero for a folder, a skip and an error. */
  Size: number
  /**
   * A skip's reason as a code with its values, which entryNote words in the
   * reader's language. An entry from an older engine has only the Note.
   */
  Code?: string
  Vars?: Record<string, string>
  /** When the run wrote the line. An older engine does not say. */
  At?: string
}

/** One thing that happened to one file, with the run it belonged to. */
export type Touch = RunEntry & {
  Run: number
  Job: string
  When: string
  /** The line's place in its run; with Job and When it names the line before and after the run is stored. */
  Seq: number
}

/**
 * The configuration's top-level keys, apart from the job list. Open, so a key
 * this build has never heard of survives being read and written back.
 */
export type Settings = {
  bwlimit?: string
  parallelJobs?: number
  /** Holds every job's automatic runs; a job still runs when started by hand. */
  pauseAutomatic?: boolean
  history?: string
  /** How long a run is kept, as a Go duration such as "720h". Empty is ninety days, "0" keeps every run. */
  historyKeep?: string
  /**
   * What a new job starts with, the engine's own values for every setting a
   * job carries. Only read: a save leaves it out.
   */
  newJob?: Partial<RawJob>
  /**
   * What a scheduled run does after it fails. Engine-wide rather than per job,
   * because patience after a failure depends on the machine, not the folder pair.
   */
  retry?: {
    /** Further tries before it waits for the clock. Zero means none, and
     *  undefined means the engine's own three. */
    attempts?: number
    /** Before the first further try, as a Go duration. Each try after that
     *  waits twice as long. */
    wait?: string
  }
  /**
   * The two notes that hold nothing, and who is told about a finding. Zero
   * switches a note off, and an undefined field keeps the engine's own value.
   */
  anomalies?: {
    /** Switches the notes and their page off; a brake still holds a job. */
    off?: boolean
    failingAfter?: number
    overdueDays?: number
    notifyHeld?: boolean
    notifyNotes?: boolean
    /** Whether a run far outside its job's usual range makes a note; undefined means it does. */
    unusual?: boolean
  }
  /** The monthly check of every job's files, on unless switched off. */
  autoCheck?: { off?: boolean }
  /** A container asks GitHub once a day for a newer release and reports it. */
  updateCheck?: boolean
  /**
   * The copies of this file the engine keeps on its own. Undefined fields keep
   * the engine's own values: on, every day at 03:00, seven kept, beside the
   * file.
   */
  autoBackup?: {
    off?: boolean
    everyDays?: number
    /** HH:MM on the engine's clock. */
    at?: string
    keep?: number
    /** Empty means the backups folder beside the configuration file. */
    folder?: string
    /** Whether the sign-ins of the targets go in while a password locks the backups. */
    credentials?: boolean
  }
  /** Shared lists, by name. A job includes or excludes each by name. */
  excludeSets?: Record<string, string[]>
  /** The folders this instance shares with the others of its group. */
  shares?: SharedFolder[]
  /** Shared lists read from the text files in the lists folder, which only those files change. */
  listFiles?: Record<string, string[]>
  /** The folder the engine reads those files from. */
  listsFolder?: string
  notify?: Notify
  [key: string]: unknown
}

/**
 * What the runs added up to, day by day. Every day in the window is present,
 * including empty ones, so a machine at rest does not look like one that stopped.
 */
export type HistoryStats = {
  from: string
  to: string
  /** The window actually used, so a request that was cut down says so. */
  days: number
  zone: string
  job: string
  byJob: boolean
  rows: DailyStat[]
  totals: StatCounts
}

export type StatCounts = {
  runs: number
  failed: number
  copied: number
  moved: number
  trashed: number
  /** What jobs without a trash deleted for good, which trashed leaves out. */
  deleted: number
  conflicts: number
  dirsMade: number
  dirsRemoved: number
  unchanged: number
  skipped: number
}

export type DailyStat = StatCounts & { day: string; job: string }

/**
 * One thing wrong with a job. The engine's own sentence travels beside the
 * code, so a locale can take codes over one at a time.
 */
export type CheckFinding = {
  code: string
  side?: string
  vars?: Record<string, string>
  text: string
  /** Fatal means a run would not get off the ground. */
  fatal: boolean
}

export type CheckReport = {
  job: string
  ok: boolean
  findings: CheckFinding[]
}

export type VerifyFinding = {
  code: string
  path: string
  side?: string
  vars?: Record<string, string>
  text: string
  /** No future run will notice this by itself: the record says both sides
   *  agree and they do not. */
  invisible: boolean
}

export type VerifyReport = {
  job: string
  checked: number
  found: number
  returned: number
  truncated: boolean
  findings: VerifyFinding[]
}

/**
 * One thing in a job's bin.
 *
 * `filed` is null when the run id cannot be read; such an entry is listed but
 * never pruned by age. `modified` is the file's own time, not when it was
 * deleted, because a local move is a rename.
 */
export type TrashEntry = {
  path: string
  runId: string
  remote: string
  size: number
  filed: string | null
  modified: string
}

export type TrashListing = {
  job: string
  side: string
  store: string
  /** Uncapped, so a shortened list can never read as a complete one. */
  total: number
  entries: TrashEntry[]
  /** Fingerprints every entry; emptying or pruning sends it back. */
  mark: string
}

/** One side of one job in the listing across every job. */
export type TrashSide = TrashListing & {
  dir: string
  /** What the side holds in bytes, counting entries beyond those listed. */
  bytes: number
  /** Why the side could not be read, such as a drive that is not attached. */
  error?: string
  /** The kind of failure the engine read from `error`, where it knows one. */
  failure?: Failure
  /** Only the job's VPN reaches the side, and it is off, so nobody looked. */
  unchecked?: boolean
}

/**
 * A conflict a run kept both versions of that nobody has decided yet. `copy`
 * is the set-aside version, and deciding names the conflict by it. `side` is
 * the side that version came from; the plain name holds the other one.
 */
export type OpenConflict = {
  job: string
  copy: string
  plain: string
  side: 'left' | 'right'
  /** When the run that kept both began. */
  at: string
  left: SideVersion
  right: SideVersion
  /** The engine's reason code, such as changedBoth; missing for a copy set aside by an older build. */
  why?: string
}

export type ConflictListing = {
  conflicts: OpenConflict[]
  /** Jobs whose conflicts could not be read right now, and why, or that were left unchecked while their VPN is off. */
  unread: { job: string; error: string; failure?: Failure; unchecked?: boolean }[]
}

export type RunEvent = {
  job: string
  /** `moving` carries the files in the air and the speed, and the phase has
   *  to be known so its frames do not fall through to the generic handler.
   *  See App.tsx. `group` names no job and says only that the pairing group
   *  changed. A preview sends how far it has read as `previewing`, with the
   *  fields of a progress event, and ends with `previewed`. `check` names no
   *  job either, and comes when a monthly check starts and when it ends. */
  phase: 'started' | 'progress' | 'finished' | 'moving' | 'anomaly' | 'group' | 'previewing' | 'previewed' | 'device' | 'check'
  error?: string
  /** On `finished`: a safety brake refused the run, which is a finding and no failure. */
  held?: boolean
  /** On `anomaly`: the id of a finding that is new and worth telling somebody. */
  told?: string
  done?: number
  total?: number
  kind?: string
  path?: string
  /** Which side the work lands on, or the side being read. */
  side?: string
  /** What the step's log line says beyond its kind; see RunEntry.Note. */
  note?: string
  /** Set while the job is still being read, before anything moves. */
  stage?: 'list' | 'compare'
  /** The total is the last run's count, so this run may pass it. */
  guess?: boolean
  /** Bytes a second, on a `moving` frame, while anything moves at all. */
  speed?: number
  /** The files in transfer, on a `moving` frame. */
  moving?: Moving[]
  /** How much of the run's plan is done, from 0 to 1, with the bytes across in files in transfer. */
  share?: number
}

/** A refusal from the engine. The status tells a wrong password from a lockout
 *  without reading the English message. */
/** The automatic backups as GET /api/config/backups lists them (internal/daemon/backups.go). */
export interface AutoBackups {
  on: boolean
  /** Where they go, resolved to a full path. */
  folder: string
  /** Newest first. */
  files: { name: string; bytes: number; made: string }[]
  /** How the last try in this run of the engine went, null before the first. */
  last: { at: string; file?: string; unchanged?: boolean; error?: string } | null
  /** The next backup opens only with the app's password. */
  locked: boolean
}

/** The host names an engine opens under (internal/web/hosts.go). */
export interface HostNames {
  /** Whether a name nobody allowed is refused at the moment. */
  asks: boolean
  allowed: string[]
  /** The names refused lately, the newest first. */
  waiting: string[]
}

/** What an engine can wait for before it starts: the install's key or the targets (internal/web/startgate.go). */
export type StartSecret = 'key' | 'targets'

export class ApiError extends Error {
  status: number
  /** A word the server adds where the interface should say it in its own words. */
  code?: string
  /** What that sentence fills in, such as the jobs that hold on to a target. */
  values?: Record<string, string>
  /** The kind of failure the engine named in its message (internal/failure). */
  failure?: Failure
  /** With `unknownHost`: the name the page was opened under. */
  host?: string
  /** With `signInAgain`: the password may stand in for a new sign-in. */
  askPassword?: boolean
  constructor(message: string, status: number, code?: string, values?: Record<string, string>, failure?: Failure) {
    super(message)
    this.status = status
    this.code = code
    this.values = values
    this.failure = failure
  }
}

/** One list file, with the path the engine reads it from. */
export type ListText = { name: string; text: string; file: string }

/** Why the sign-in page comes back: the session ended, or a change wants a fresh sign-in. */
export type SignedOutWhy = 'ended' | 'again'

const signedOut = new Set<(why: SignedOutWhy) => void>()

/**
 * Calls `fn` whenever the engine turns this browser away for want of a
 * session, which happens when the session runs out or the password changes
 * elsewhere. Returns the function that stops the calls.
 */
export function whenSignedOut(fn: (why: SignedOutWhy) => void): () => void {
  signedOut.add(fn)
  return () => {
    signedOut.delete(fn)
  }
}

export function endSession(why: SignedOutWhy) {
  signedOut.forEach((fn) => fn(why))
}

const nameRefused = new Set<(host: string) => void>()

/**
 * Calls `fn` with the host name whenever the engine refuses this browser
 * because nobody allowed the name it opened the page under. Returns the
 * function that stops the calls.
 */
export function whenNameRefused(fn: (host: string) => void): () => void {
  nameRefused.add(fn)
  return () => {
    nameRefused.delete(fn)
  }
}

// Only the guard's own refusal ends the session. The sign-in answers a wrong
// password or code with a code of its own.
const endsSession = (e: ApiError) => e.status === 401 && e.code === 'signInFirst'

// Checks the status before parsing, so a 500 with an HTML page does not turn
// into a JSON error somewhere else.
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // The server takes a change only as JSON, so a page on another site cannot
  // send one as a form; a change without a body is labelled the same.
  const method = (init?.method ?? 'GET').toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') {
    init = { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } }
  }
  const res = await fetch(at(path), init)
  if (!res.ok) throw await refusal(res)
  return (await res.json()) as T
}

async function refusal(res: Response): Promise<ApiError> {
  const e = await failure(res)
  if (endsSession(e)) endSession('ended')
  if (e.code === 'unknownHost') nameRefused.forEach((fn) => fn(e.host ?? window.location.hostname))
  return e
}

/**
 * The error a failed answer carries, or its status line when it has none. A
 * code without an error is a refusal the page words itself.
 */
async function failure(res: Response): Promise<ApiError> {
  try {
    const body = await res.json()
    // A change that wants a fresh sign-in answers as the kit's own routes do,
    // with the code where the message would be.
    if (body?.error === 'signInAgain') return Object.assign(new ApiError(body.error, res.status, body.error), { askPassword: body.askPassword === true })
    if (body?.error || body?.code) {
      const e = new ApiError(body.error ?? res.statusText, res.status, body.code, body.values, body.failure ?? undefined)
      return body.host ? Object.assign(e, { host: String(body.host) }) : e
    }
  } catch {
    // The body was not the JSON error shape; the status line has to do.
  }
  return new ApiError(res.statusText, res.status)
}

/** A change answered with nothing, 204, which request would fail to read. */
async function send(path: string, method: string, body?: unknown): Promise<void> {
  const res = await fetch(at(path), {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw await refusal(res)
}

/** A file for the import: its text, or base64 in data for one that is not text. */
export type ImportFile = { text: string; data?: string }

function importBody(file: ImportFile) {
  return file.data ? { data: file.data } : { file: file.text }
}

function post<T>(path: string, body: unknown = {}): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/** The query of a folder listing; without a path it asks for the roots. */
function browseQuery(path?: string, hidden?: boolean): string {
  if (!path) return ''
  return `?path=${encodeURIComponent(path)}${hidden ? '&hidden=1' : ''}`
}

/** What an instance tells the others of its group it is. */
export type Deployment = 'container' | 'server' | 'desktop' | 'phone' | 'android'

/** How files to a member travel now. An older engine sends none. */
export type MemberRoute = 'lan' | 'yggdrasil' | 'relay'

/** Another instance of the group, reachable now. */
export type GroupMember = { id: string; name: string; deployment: Deployment; address?: string; approved: boolean; reached: boolean; route?: MemberRoute }

/** An instance approved in the group that the relay does not see now. */
export type AwayMember = { id: string; name: string; deployment: Deployment; address?: string; lastSeen: number }

/**
 * Where this instance stands in its group (internal/web/pairing.go). It never
 * carries the phrase, which only revealPhrase hands out.
 */
export type ConnectInfo = {
  active: boolean
  connected: boolean
  /** Anyone can sign in here, so showing the phrase wants a fresh sign-in. */
  passwordSet: boolean
  relayMode: RelayMode
  /** The relay dialled now, empty when none is. */
  relayUrl: string
  projectRelayUrl: string
  name: string
  deployment: Deployment
  members: GroupMember[]
  away: AwayMember[]
  /** Seconds since this instance made or entered its phrase. */
  joinedAgo: number
  /** Whether another instance has been here since. */
  memberSeen: boolean
  /** Instances whose key waits for approval here. */
  pending: { id: string; name: string; fingerprint: string }[]
  /** Whether another instance said lately that this one waits for approval there. */
  awaiting: boolean
  /** Instances paired here before the fortress that did not follow into it in time. */
  behind: { id: string; name: string; deployment: Deployment }[]
  /** This instance's own key, as the others list it. */
  fingerprint: string
}

export type RelayMode = 'project' | 'own'

/** A change to the relay setting: only what is given is stored. */
export type RelayChange = { mode?: RelayMode; relayUrl?: string; relayProxy?: string; serve?: boolean; serveUrl?: string }

export type RelayConfig = {
  mode: RelayMode
  relayUrl: string
  /** The SOCKS5 proxy an own relay is reached through, "" for none; the project relay ignores it. */
  relayProxy?: string
  projectRelayUrl: string
  connected: boolean
  /** Whether this instance runs the relay of its group at /relay/connect on its own address. */
  serve: boolean
  /** Where the others reach this instance from outside, which it tells them while it serves. */
  serveUrl: string
  /** How many connections that relay holds at the moment, this instance's own included. */
  serveClients: number
  /** False on a phone and in the desktop app, which nobody else reaches. */
  canServe: boolean
  /** The instance of the group whose served relay this one calls over first, missing while it uses its own. */
  follows?: string
  /** The instance whose self-hosted relay this one took over, missing for one chosen here. */
  from?: string
  /** What the relay carried for the group today, missing until it says so. A daily of 0 means no limit. */
  usage?: RelayUsage
}

/** The words and the text for the QR code beside them. */
export type Phrase = { phrase: string; code: string }

/**
 * Another instance as the overview shows it: its jobs once both sides
 * approved each other, or why there are none.
 */
export type OtherInstance = {
  id: string
  name: string
  deployment: Deployment
  /** The system it runs on, such as "Unraid" or "Windows 11", missing for one that does not say. */
  system?: string
  /** The release it runs, missing for one that does not answer. */
  version?: string
  address?: string
  /** "locked" when it has a password and this instance has none. */
  state: 'ok' | 'approve' | 'waiting' | 'locked' | 'away' | 'error'
  jobs?: Job[]
  /** Unix seconds, for one that is away. */
  lastSeen?: number
  error?: string
}

/** A backup another app handed back that opens only with the password it was made with. */
export type WaitingBackup = { app: string; device: string; at: string }

/** A job of another instance as it is edited from here: the entry as the file there holds it, without its commands. */
export type OpenedJob = { job: RawJob }

/**
 * What a side on another instance can name: its targets by name alone, its
 * marked drives and the names of its shared lists.
 */
export type InstancePlaces = {
  targets: { name: string; label?: string; type: string; provider?: string; mark?: string }[]
  drives: { id: string; label: string; path: string; attached: boolean }[]
  excludeSets: string[]
}

/** One folder's listing, as the folder picker walks it. */
export type FolderListing = { path: string; parent: string; shown?: string; entries: { name: string; path: string }[] }

/**
 * Which way a refused phrase went wrong, from the kit's phrase package, with the
 * word and its place for an unknown one.
 */
export type PhraseProblem = 'word_count' | 'unknown_word' | 'checksum'

/**
 * Which runs a history listing asks for. Mirrors internal/history's Show, with
 * 'all' standing for the server's empty string so a selector has a value.
 */
export type HistoryShow = 'all' | 'changed' | 'failed'

export interface WifiState {
  name: string
  denied: boolean
}

export const api = {
  jobs: () => request<Job[]>('/api/jobs'),
  /** The runs under way with how far each has got, for a page that opened during one. */
  working: () => request<Working[]>('/api/working'),
  /** Aborting the signal stops the preview, unless another screen waits for it too. */
  plan: (name: string, signal?: AbortSignal) => request<Plan>(`/api/jobs/${encodeURIComponent(name)}/plan`, { signal }),
  /**
   * The run log, newest first. `show` filters at the server: a watching job
   * writes a run a minute, so filtering the fetched page would miss most runs.
   * `going` lists the runs still going among them.
   */
  history: (job?: string, show: HistoryShow = 'all', limit = 50, since = '', until = '', going = false) =>
    request<Run[]>(
      `/api/history?limit=${limit}` +
        (going ? '&going=1' : '') +
        (job ? `&job=${encodeURIComponent(job)}` : '') +
        (show !== 'all' ? `&show=${show}` : '') +
        // Plain dates, so the server decides in its own zone where a day begins.
        (since ? `&since=${since}` : '') +
        (until ? `&until=${until}` : ''),
    ),

  /** Every job's newest run, counting its runs since `since`, a full RFC 3339 time. */
  latestRuns: (since: string) =>
    request<LatestRun[]>(`/api/history/latest?since=${encodeURIComponent(since)}`),

  /**
   * Start a run. `only` sends exactly the ticked paths, and an empty array
   * means nothing rather than everything. `shown` says what each of them was
   * listed as doing; the engine plans afresh and leaves a path alone whose
   * action or file has changed since. `flip` names the rows turned around, so the
   * other side wins for them.
   */
  run: (name: string, only?: string[], resolve?: Record<string, Resolution>, shown?: Record<string, Shown>, flip?: string[]) =>
    request<{ job: string; status: string }>(`/api/jobs/${encodeURIComponent(name)}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(only === undefined ? {} : { only }),
        ...(resolve && Object.keys(resolve).length > 0 ? { resolve } : {}),
        ...(shown ? { shown } : {}),
        ...(flip && flip.length > 0 ? { flip } : {}),
      }),
    }),

  /**
   * Cancel a running job. There is nothing to resume: the next run starts from
   * the beginning. `false` means nothing was running under that name.
   */
  stopJob: (name: string) =>
    request<{ stopped: boolean }>(`/api/jobs/${encodeURIComponent(name)}/stop`, {
      method: 'POST',
    }),

  /** What one run did, path by path. Fetched when a run is opened, not with the list. */
  runEntries: (id: number) => request<RunEntry[]>(`/api/history/${id}/entries`),


  /**
   * The same log across every job. An empty argument does not narrow. The
   * database does the filtering, because the log is far longer than a page.
   */
  log: (job = '', kinds: string[] = [], q = '', limit = 100) =>
    request<Touch[]>(
      `/api/log?limit=${limit}` +
        (job ? `&job=${encodeURIComponent(job)}` : '') +
        (q ? `&q=${encodeURIComponent(q)}` : '') +
        (kinds.length ? `&kind=${encodeURIComponent(kinds.join(','))}` : ''),
    ),

  /**
   * Tests settings that are not saved yet (internal/remotes/trycheck.go).
   * `remote` names the target being edited, whose stored secrets fill the
   * password boxes the form left empty.
   */
  /**
   * Sends a test message through one channel as the page shows it. The engine
   * fills in the secrets the page holds placeholders for, and a refusal comes
   * back as ok:false with a code to translate and the HTTP status, if any.
   */
  /** The VPN settings: the providers and the VPNs set up with them, and where each stands. A login never comes back. */
  vpn: () => request<VpnState>('/api/vpn'),
  /** Sets a new VPN up with a provider, beside those there are. */
  addVpn: (provider: string, fields: Partial<Record<VpnField, string>>) =>
    request<{ id: string; state: VpnState }>('/api/vpn', { method: 'POST', body: JSON.stringify({ provider, fields }) }),
  /** Changes a VPN's login. An empty field keeps what is stored. */
  saveVpn: (id: string, fields: Partial<Record<VpnField, string>>) =>
    request<VpnState>(`/api/vpn/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ fields }) }),
  forgetVpn: (id: string) => request<VpnState>(`/api/vpn/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Brings a VPN up as a run would, asks which address traffic leaves by, and takes it down. */
  testVpn: (id: string) =>
    request<{ ok: boolean; reason?: string; state: VpnState }>(`/api/vpn/${encodeURIComponent(id)}/test`, { method: 'POST' }),

  testNotify: (channel: Channel) =>
    request<{ ok: boolean; code?: string; status?: number; reason?: string }>('/api/notify/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel }),
    }),

  tryRemote: (type: string, settings: Record<string, string>, remote?: string) =>
    request<CheckAnswer>('/api/remotes-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, settings, name: remote ?? '' }),
    }),

  /** Identical files on one side. Not across both, because a job's two sides are supposed to match. */
  duplicates: (job: string, side: 'left' | 'right', limit = 200) =>
    request<Duplicates>(
      `/api/jobs/${encodeURIComponent(job)}/duplicates/${side}?limit=${limit}`,
    ),

  /** The last month of runs, one row per day. An empty job name means all of them. */
  historyStats: (job?: string, days = 30) =>
    request<HistoryStats>(
      `/api/history/stats?days=${days}${job ? `&job=${encodeURIComponent(job)}` : ''}`,
    ),

  settings: () => request<Settings>('/api/settings'),

  /**
   * The setup as text: locked with the app's password, or without the targets
   * while there is none.
   */
  backup: async (): Promise<string> => {
    const res = await fetch(at('/api/key/backup'), { method: 'POST', headers: { 'Content-Type': 'application/json' } })
    if (!res.ok) throw await refusal(res)
    return res.text()
  },

  /** Where the automatic backups go, which are there and how the last one went. */
  autoBackups: () => request<AutoBackups>('/api/config/backups'),

  /** How the install's key is kept. */
  key: () => request<AppKey>('/api/key'),

  /** Sets the password of an app without a sign-in, or removes it when next is empty. */
  setAppPassword: (current: string, next: string) =>
    request<AppKey>('/api/key/password', { method: 'PUT', body: JSON.stringify({ current, password: next }) }),

  /** Makes new recovery codes in place of the ones before. Where nobody signs in, it takes the password. */
  newKeyCodes: (current?: string) => post<{ codes: string[] }>('/api/key/codes', { current }),

  /** Types what an engine waits for before it starts. */
  openStart: (what: StartSecret, secret: string) => post<unknown>('/api/start-secret', { for: what, secret }),

  /**
   * Put a backup back, with the password that was in force when it was made. Validated by
   * the same rules a hand-written file is.
   */
  restoreConfig: (doc: string, password: string) => post<{ jobs: number }>('/api/config/restore', { doc, password }),

  /** The backup from another app that waits for its password, null while none does. */
  waitingBackup: () => request<{ waiting: WaitingBackup | null }>('/api/config/waiting').then((r) => r.waiting),
  /** Puts that backup back. A refusal leaves everything as it was, the backup included. */
  restoreWaiting: (password: string) => post<{ jobs: number }>('/api/config/waiting', { password }),
  /** Throws that backup away here. The app that brought it keeps its own. */
  dropWaiting: () => send('/api/config/waiting', 'DELETE'),

  /** What importing a file would do. A locked ArrowLoop backup needs its password for that. Saves nothing. */
  checkImport: (file: ImportFile, password?: string) => post<ImportPlan>('/api/import/check', { ...importBody(file), password }),

  /** Adds what checkImport showed. The engine reads the file again rather than trusting a plan. */
  applyImport: (file: ImportFile) => post<ImportPlan>('/api/import', importBody(file)),

  /** Deletes the runs older than historyKeep, apart from the ones each job's schedule is read from. */
  pruneHistory: () => post<{ runs: number }>('/api/history/prune', {}),

  /** The newest lines of the system log, newest first. */
  systemLog: () => request<SystemLine[]>('/api/system-log'),

  /** Save the settings. The server merges, so a key this build does not send stays. */
  saveSettings: (settings: Settings) =>
    request<Settings>('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    }),

  /** A list from the lists folder as its file reads, comments and blank lines too. */
  listText: (name: string) => request<ListText>(`/api/lists/${encodeURIComponent(name)}`),

  /**
   * Writes a list file. A line the engine cannot read as a pattern is refused
   * with the code list-line and its number under values.line.
   */
  saveList: (name: string, text: string) =>
    request<ListText & { patterns: string[] }>(`/api/lists/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: JSON.stringify({ text }),
    }),

  /** Can this job even work: both sides there, writable, room, record readable. */
  checkJob: (name: string) =>
    request<CheckReport>(`/api/jobs/${encodeURIComponent(name)}/check`, { method: 'POST' }),

  /** Do the two sides match what the record says about them. */
  verifyJob: (name: string) =>
    request<VerifyReport>(`/api/jobs/${encodeURIComponent(name)}/verify`),

  restoreTrash: (job: string, side: string, path: string, runId: string) =>
    request<{ restored: string }>(`/api/jobs/${encodeURIComponent(job)}/trash/${side}/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, runId }),
    }),

  /**
   * The trash of every job's two sides, or of the one job named. A side only
   * its job's VPN reaches comes back unchecked while that VPN is off, unless
   * `connect` brings it up for the job named.
   */
  trashAll: (job?: string, connect = false) =>
    request<{ sides: TrashSide[] }>(`/api/trash${job ? `?job=${encodeURIComponent(job)}${connect ? '&connect=1' : ''}` : ''}`),

  /** Removes one trashed file for good. */
  deleteTrash: (job: string, side: string, path: string, runId: string) =>
    post<{ deleted: string }>(`/api/jobs/${encodeURIComponent(job)}/trash/${side}/delete`, { path, runId }),

  /** Removes everything in one side's trash. */
  emptyTrash: (job: string, side: string, mark: string) =>
    post<{ entries: number; bytes: number }>(`/api/jobs/${encodeURIComponent(job)}/trash/${side}/empty`, { mark }),

  /** Every open conflict, or those of the one job named. */
  anomalies: () => request<FindingListing>('/api/anomalies'),
  /** Every job with how far its runs are learned, and its usual ranges once they are. */
  learning: () => request<JobLearning[]>('/api/anomalies/learning'),

  /**
   * Answers a held job: `run` lets the refused change through as shown, `back`
   * undoes it where it was made. `mark` names the change that was shown, and
   * another one than that is refused. The run reports through the event stream.
   */
  answerAnomaly: (id: string, answer: 'run' | 'back', mark?: string) =>
    post<{ job: string; status: string }>(`/api/anomalies/${encodeURIComponent(id)}/${answer}`, mark ? { mark } : undefined),

  /** The job's monthly check with the files the last one found. */
  fileCheck: (job: string) => request<FileCheckReport>(`/api/jobs/${encodeURIComponent(job)}/file-check`),

  acknowledgeAnomaly: (id: string) =>
    post<{ acknowledged: boolean }>(`/api/anomalies/${encodeURIComponent(id)}/acknowledge`),

  /** Open conflicts, with a job whose VPN is off left unchecked unless `connect` brings it up for the job named. */
  conflicts: (job?: string, connect = false) =>
    request<ConflictListing>(`/api/conflicts${job ? `?job=${encodeURIComponent(job)}${connect ? '&connect=1' : ''}` : ''}`),

  /**
   * Carries out choices on one job's open conflicts and answers once they are
   * done. A 409 means the job is running and the choices were not applied. A
   * conflict whose files no longer match `left` and `right` is skipped.
   */
  decide: (job: string, decisions: { copy: string; keep: Resolution; left: SideVersion; right: SideVersion }[]) =>
    post<{ job: string; run: Run }>(`/api/jobs/${encodeURIComponent(job)}/conflicts`, { decisions }),

  /** Both versions of one open conflict, named by its set-aside copy, to tell them apart before one is kept. */
  compareConflict: (job: string, copy: string) =>
    request<Comparison>(`/api/jobs/${encodeURIComponent(job)}/conflicts/compare?copy=${encodeURIComponent(copy)}`),

  pruneTrash: (job: string, side: string, olderThanDays: number, mark: string) =>
    request<{ entries: number; bytes: number; unknown: number }>(
      `/api/jobs/${encodeURIComponent(job)}/trash/${side}/prune`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ olderThanDays, mark }),
      },
    ),

  remotes: () =>
    request<{
      remotes: Remote[]
      backends: Backend[]
      providers: Provider[]
      /** Compiled-in backends no provider entry covers. */
      unlisted: Backend[] | null
    }>('/api/remotes').then((got) => {
      learnTargets(got.remotes)
      return got
    }),

  /**
   * Writes the target with this id. A label renames it, and the id stays, so
   * the jobs on it keep their sides.
   */
  saveRemote: (name: string, type: string, settings: Record<string, string>, label?: string) =>
    request<{ saved: string }>(`/api/remotes/${encodeURIComponent(name)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, settings, label }),
    }),

  /** Adds a target called `label`. The engine makes its id and answers it as `saved`. */
  addRemote: (label: string, type: string, settings: Record<string, string>) =>
    request<{ saved: string }>('/api/remotes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label, type, settings }),
    }),

  deleteRemote: (name: string) =>
    request<{ deleted: string }>(`/api/remotes/${encodeURIComponent(name)}`, { method: 'DELETE' }),

  /**
   * Open a target and list it. A refusal comes back as ok:false, not an error
   * status. `connect` brings up the VPN of a job on the target, for a check
   * somebody asked for.
   */
  checkRemote: (name: string, connect = false) =>
    request<CheckAnswer>(`/api/remotes/${encodeURIComponent(name)}/check${connect ? '?connect=1' : ''}`, {
      method: 'POST',
    }),

  /** How full a target is. A request of its own because it goes over the network. */
  aboutRemote: (name: string, connect = false) =>
    request<Usage>(`/api/remotes/${encodeURIComponent(name)}/about${connect ? '?connect=1' : ''}`),

  /** What this build can do. Every build answers, so asking never fails. */
  capabilities: () =>
    request<{ window: boolean; security?: boolean; passwordFromEnv?: boolean; ownPassword?: boolean; pairing?: boolean; vpn?: boolean; device?: boolean; wifi?: boolean; version: string }>('/api/capabilities'),

  /** The wifi a laptop is on, or none, and whether the system keeps its name back. */
  wifi: () => request<WifiState>('/api/wifi'),

  /** Opens the place in the system where access to the wifi's name is granted. */
  askWifiAccess: () => send('/api/wifi/access', 'POST'),

  /**
   * The versions this build is made of, for the Info tile. `newRelease` is the
   * newer release the last check found and `checkedAt` when it ran;
   * `installer` is the installer a desktop build ships with.
   */
  versions: () =>
    request<{
      arrowloop: string
      rclone: string
      age?: string
      adiantum?: string
      parleyport?: string
      yggdrasil?: string
      go: string
      deployment?: Deployment
      /** The system this instance runs on, missing where it cannot tell. */
      system?: string
      newRelease?: string
      checkedAt?: string
      installer?: string
    }>('/api/versions'),

  /** The notes of this release and every one before it, newest first, in Markdown. */
  releaseNotes: () => request<{ notes: { version: string; body: string }[] }>('/api/release-notes'),

  /**
   * Asks GitHub for the newest release. A check that cannot run rejects with
   * an ApiError whose code says why: dev-build, offline, rate-limited or
   * bad-response.
   */
  updateCheck: () =>
    request<{ current: string; latest: string; updateAvailable: boolean; releaseUrl: string }>(
      '/api/update-check',
      { method: 'POST' },
    ),

  /**
   * The bug report: a zip with a summary, the system, a CPU profile, the
   * settings and jobs without secrets, the last runs and the recent log.
   */
  diagnostics: async (): Promise<Blob> => {
    const res = await fetch(at('/api/diagnostics'))
    if (!res.ok) throw await failure(res)
    return res.blob()
  },

  /** The folders inside one folder. An empty path asks for the roots. */
  browse: (path?: string, hidden?: boolean) => request<FolderListing>(`/api/browse${browseQuery(path, hidden)}`),

  /**
   * The network shares this computer is already connected to, such as a
   * mapped drive. Only Windows reports any.
   */
  shares: () => request<{ shares: Share[] }>('/api/shares'),

  /** The host names somebody allowed and the ones refused lately. Each change answers with both. */
  hosts: () => request<HostNames>('/api/hosts'),
  allowHost: (host: string) => request<HostNames>('/api/hosts', { method: 'POST', body: JSON.stringify({ host }) }),
  dismissHost: (host: string) => request<HostNames>('/api/hosts/dismiss', { method: 'POST', body: JSON.stringify({ host }) }),
  dropHost: (host: string) => request<HostNames>(`/api/hosts/${encodeURIComponent(host)}`, { method: 'DELETE' }),

  /** Makes one folder inside `parent`. The server refuses a name that is a path. */
  makeDir: (parent: string, name: string) =>
    request<{ path: string }>('/api/browse/mkdir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parent, name }),
    }),

  /**
   * The window settings, which only a desktop build has. The capabilities are
   * asked first, so a container does not log an expected 404 on every load.
   */
  window: async (): Promise<WindowSettings | null> => {
    const can = await api.capabilities().catch(() => ({ window: false }))
    if (!can.window) return null
    return request<WindowSettings>('/api/window')
  },

  /** Where the desktop app's own update stands. */
  windowUpdate: () => request<DeskUpdate>('/api/window/update'),

  /** "Update now": the desktop app puts the newest release in place and restarts into it. */
  startUpdate: () => request<DeskUpdate>('/api/window/update', { method: 'POST' }),

  /** Ends the desktop app, which starts again on the version in place. */
  restart: () => request<{ restarting: boolean }>('/api/window/restart', { method: 'POST' }),

  saveWindow: (settings: WindowSettings) =>
    request<WindowSettings>('/api/window', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    }),

  /**
   * The registered drives. `registering` says whether a drive can be
   * registered here at all, which a container cannot, and `letters` whether
   * the system names its drives by letter rather than by folder.
   */
  volumes: () => request<{ volumes: Volume[]; registering: boolean; letters: boolean }>('/api/volumes'),

  volumeCandidates: () =>
    request<{ candidates: DriveCandidate[] }>('/api/volumes/candidates'),

  markVolume: (mount: string, label: string) =>
    request<Volume>('/api/volumes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mount, label }),
    }),

  forgetVolume: (id: string) =>
    request<{ forgotten: string }>(`/api/volumes/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  config: () => request<{ jobs: RawJob[]; groups?: JobGroup[] }>('/api/config'),

  /** Writes the groups and where the list puts each job, in one go, since a drop changes both. */
  saveGroups: (groups: JobGroup[], jobs: { job: string; group: string }[]) =>
    request<{ groups: JobGroup[] }>('/api/groups', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groups, jobs }),
    }),

  /** Runs a group's jobs one after another, stopping at the first that does not end well. */
  runGroup: (id: string) => post<{ group: string }>(`/api/groups/${encodeURIComponent(id)}/run`),

  /** Write the whole job list back. It is validated as a whole, and a refusal changes nothing. */
  saveConfig: (jobs: RawJob[]) =>
    request<{ jobs: RawJob[] }>('/api/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobs }),
    }),

  /** Where this instance stands in its group. Asking also greets the others, which is how two instances meet. */
  connect: () => request<ConnectInfo>('/api/connect'),

  /** Starts a group with a new phrase. The only answer that carries the words without a fresh sign-in. */
  makePhrase: () => post<Phrase & { info: ConnectInfo }>('/api/connect/activate'),

  /** Joins the group of another instance's words, or of the text its QR code holds. */
  joinGroup: (phrase: string) => post<ConnectInfo>('/api/connect/join', { phrase }),

  /** Shows the phrase again, which wants a fresh sign-in where anyone can sign in. */
  revealPhrase: () => post<Phrase>('/api/connect/reveal'),

  leaveGroup: () => send('/api/connect', 'DELETE'),

  /** What the others call this instance; empty for the computer's name. */
  renameInstance: (name: string) =>
    request<ConnectInfo>('/api/connect', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    }),

  approveMember: (id: string) => send(`/api/connect/devices/${encodeURIComponent(id)}/approve`, 'POST', {}),

  refuseMember: (id: string) => send(`/api/connect/devices/${encodeURIComponent(id)}/refuse`, 'POST', {}),

  /** Takes another instance out of the group on every instance of it. */
  removeMember: (id: string) => send(`/api/connect/members/${encodeURIComponent(id)}`, 'DELETE'),

  fortress: () => request<FortressInfo>('/api/fortress'),

  /** Joins the fortress of a phrase. The paired instances follow by themselves. */
  joinFortress: (phrase: string) => post<FortressInfo>('/api/fortress/join', { phrase }),

  /** Shows the fortress phrase again, behind a fresh sign-in as the group's phrase is. */
  showFortressPhrase: () => post<Phrase>('/api/fortress/phrase/show'),

  /** Gives the fortress a new phrase, behind a fresh sign-in as showing it is. */
  changeFortressPhrase: () => post<Phrase & { left: FortressLeft[] }>('/api/fortress/phrase'),

  /** What the other apps of the fortress call this instance; empty for the computer's name. */
  nameInFortress: (device: string) =>
    request<FortressInfo>('/api/fortress/device', { method: 'PUT', body: JSON.stringify({ device }) }),

  setFortressPermission: (p: FortressPermission) =>
    request<FortressInfo>('/api/fortress/permissions', { method: 'PUT', body: JSON.stringify(p) }),

  /** Takes another member out of the fortress, here and at every member in reach. */
  removeFortressMember: (id: string) => request<FortressInfo>(`/api/fortress/members/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  /** Leaves the fortress, and with it the pairing its phrase holds. */
  leaveFortress: () => request<FortressInfo>('/api/fortress', { method: 'DELETE' }),

  /** Steps out of the fortress and keeps the pairing. The members keep its place. */
  stepOutOfFortress: () => post<FortressInfo>('/api/fortress/step-out'),

  /** Comes back into the fortress after stepping out, on the phrase it holds. */
  rejoinFortress: () => post<FortressInfo>('/api/fortress/rejoin'),

  /** Opens another member's pages through the fortress and answers the path of the tab that shows them. */
  openFortressMember: (id: string) => post<{ path: string }>(`/api/fortress/open/${encodeURIComponent(id)}`),

  /** Another member's status report and the end of its log, newest first. */
  fortressMemberStatus: (id: string, lang: string) =>
    request<MemberStatus>(`/api/fortress/members/${encodeURIComponent(id)}/status?lang=${encodeURIComponent(lang)}`),

  relay: () => request<RelayConfig>('/api/relay/config'),

  saveRelay: (change: RelayChange) =>
    request<RelayConfig>('/api/relay/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(change),
    }),

  /** The other instances of the group with their jobs, asked side by side. */
  instances: () => request<OtherInstance[]>('/api/instances'),

  runOnInstance: (id: string, job: string) =>
    post<{ job: string; status: string }>(`/api/instances/${encodeURIComponent(id)}/jobs/${encodeURIComponent(job)}/run`),

  stopOnInstance: (id: string, job: string) =>
    post<{ stopped: boolean }>(`/api/instances/${encodeURIComponent(id)}/jobs/${encodeURIComponent(job)}/stop`),

  instanceJob: (id: string, job: string) =>
    request<OpenedJob>(`/api/instances/${encodeURIComponent(id)}/jobs/${encodeURIComponent(job)}/config`),

  /** Saves a job on the instance it belongs to, which checks it by its own rules and may refuse it. */
  saveInstanceJob: (id: string, job: string, entry: RawJob) =>
    request<OpenedJob>(`/api/instances/${encodeURIComponent(id)}/jobs/${encodeURIComponent(job)}/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    }),

  instancePlaces: (id: string) => request<InstancePlaces>(`/api/instances/${encodeURIComponent(id)}/places`),
  /**
   * Opens a window on another instance and returns the address it shows that
   * instance's interface under. The instance is asked first, so one that
   * cannot be opened fails here rather than in a frame.
   */
  openInstance: (id: string) =>
    request<{ path: string }>(`/api/remote/${encodeURIComponent(id)}/window`, { method: 'POST' }).then((got) => at(`/${got.path}`)),

  /** The folders another instance of the group shares. */
  instanceShares: (id: string) => request<Shared[]>(`/api/instances/${encodeURIComponent(id)}/shares`),

  /** The folders inside one folder of another instance, or its roots for an empty path. */
  browseOnInstance: (id: string, path?: string, hidden?: boolean) =>
    request<FolderListing>(`/api/instances/${encodeURIComponent(id)}/browse${browseQuery(path, hidden)}`),

  /** Puts the jobs in this order and keeps it, for a job somebody moved in a list. */
  orderJobs: (names: string[]) =>
    request<{ jobs: number }>('/api/jobs/order', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobs: names }),
    }),

  /**
   * Deletes a job's state database, so its next run compares both sides afresh. The server resolves the file from the job's
   * entry, so this has to be called while the job is still configured.
   */
  forgetJobState: (name: string) =>
    request<{ removed: number }>(`/api/jobs/${encodeURIComponent(name)}/state`, {
      method: 'DELETE',
    }),

  /** Live run events. Returns the function that closes the stream. */
  watch: (onEvent: (ev: RunEvent) => void): (() => void) => {
    if (inDesktopWindow()) return watchDesktop((data) => onEvent(data as RunEvent))
    const source = new EventSource(at('/api/events'))
    // A browser gives up on a stream that is refused rather than dropped, and
    // the refusal it saw says nothing, so another call asks, whose refusal
    // ends the session where there is none.
    source.onerror = () => {
      if (source.readyState !== EventSource.CLOSED) return
      api.capabilities().catch(() => {})
    }
    source.onmessage = (e) => {
      try {
        onEvent(JSON.parse(e.data) as RunEvent)
      } catch {
        // A malformed frame is not worth taking the stream down for.
      }
    }
    return () => source.close()
  },
}
