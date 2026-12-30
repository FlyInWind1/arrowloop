// The engine's REST API over loopback, the same one the web app uses
// (internal/web/api.go). Every other app on the phone can reach loopback too,
// so the engine answers only requests that carry the token the app started it
// with (internal/web/guard.go).

import type { RelayUsage } from "@glimstone/core/relayCard";
import type { AppKey } from "../../web/src/lib/appKey";
import { engine } from "./engine";
import type { FlipRun } from "./planFlip";
import type { EngineSettings } from "./settings";
import type { Built } from "./toolRows";
import type { FindingListing, JobLearning } from "../../web/src/lib/anomalies";
import type { FileCheck, FileCheckReport } from "../../web/src/lib/fileCheck";
import type { RunAtStart } from "../../web/src/lib/atStart";
import type { RefusedCertificate } from "../../web/src/lib/certificate";
import type { Comparison } from "../../web/src/lib/compare";
import type { Failure } from "../../web/src/lib/failure";
import type { FortressInfo, FortressLeft, FortressPermission } from "../../web/src/lib/fortress";
import type { ImportPlan } from "../../web/src/lib/importPlan";
import type { JobGroup } from "../../web/src/lib/jobGroups";
import type { Shared } from "../../web/src/lib/shares";
import type { RelayOnly } from "../../web/src/lib/targetCheck";
import type { Working } from "../../web/src/lib/working";
import type { VpnField, VpnState } from "../../web/src/lib/vpn";
import { learnTargets } from "../../web/src/lib/targetLabels";

/**
 * Sends a request to the engine. Where it listens and its token are asked for
 * every time rather than kept, since both change whenever the app starts it.
 */
async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const door = await engine.door();
  if (!door) throw new Error("the engine does not listen");
  return fetch(door.origin + path, { ...init, headers: { ...init.headers, "X-ArrowLoop-Token": door.token } });
}

/** A job as the list shows it: resolved, with its live state. */
export interface Job {
  /** Stays with the job through a rename. An older engine sends none. */
  id?: string;
  name: string;
  left: string;
  right: string;
  direction: string;
  schedule: string;
  watch: boolean;
  disabled: boolean;
  running: boolean;
  /** Running, but still waiting for another job's run to finish first. An older engine does not say. */
  queued?: boolean;
  lastSuccess: string | null;
  /**
   * When the schedule next runs this job; absent for a job without a
   * schedule, a held job, or an unparsable expression (internal/web/api.go).
   */
  nextRun?: string;
  /** Which of the job's network settings keeps that run waiting on this phone's network. */
  held?: "mobile" | "roaming" | "otherWifi" | "unknownWifi";
  /** Since when the job has waited for a drive or folder that is not there. */
  away?: string;
  /** Its last runs, newest first. */
  recent: Run[];
  /** How many days old a file has to be before a one-way job sends it. */
  minAgeDays?: number;
  /** Its shared include lists are all empty, so it takes no files. */
  includesNothing?: boolean;
  /** What a run deletes is gone for good, the other version of a decided conflict too. */
  noTrash?: boolean;
  /** The monthly check of its files, missing until one has begun. */
  check?: FileCheck;
}

/** What an engine can wait for: the password of its settings, or that of a locked rclone file. */
export type StartSecret = "key" | "targets";

/** The automatic backups as the engine lists them (internal/daemon/backups.go). */
export interface AutoBackups {
  on: boolean;
  folder: string;
  /** Newest first. */
  files: { name: string; bytes: number; made: string }[];
  /** How the last try in this run of the engine went, null before the first. */
  last: { at: string; file?: string; unchanged?: boolean; error?: string } | null;
  /** Whether a password locks each backup. */
  locked: boolean;
}

/**
 * What an instance tells the others of its group it is. The pairing shapes
 * follow web/src/lib/api.ts, which cannot be imported here, since it reaches
 * the web's i18n.ts and Vite's import.meta.glob.
 */
export type Deployment = "container" | "server" | "desktop" | "phone" | "android";

/** Another instance of the group, reachable now. */
export interface GroupMember {
  id: string;
  name: string;
  deployment: Deployment;
  address?: string;
  approved: boolean;
  reached: boolean;
  /** How files to it travel now. An older engine sends none. */
  route?: "lan" | "yggdrasil" | "relay";
}

/** An instance approved in the group that the relay does not see now. */
export interface AwayMember {
  id: string;
  name: string;
  deployment: Deployment;
  address?: string;
  /** Unix seconds. */
  lastSeen: number;
}

/** Where this engine stands in its group (internal/web/pairing.go). It never carries the phrase. */
export interface ConnectInfo {
  active: boolean;
  connected: boolean;
  passwordSet: boolean;
  relayMode: RelayMode;
  /** The relay dialled now, empty when none is. */
  relayUrl: string;
  projectRelayUrl: string;
  name: string;
  deployment: Deployment;
  members: GroupMember[];
  away: AwayMember[];
  /** Seconds since this engine made or entered its phrase. */
  joinedAgo: number;
  /** Whether another instance has been here since. */
  memberSeen: boolean;
  /** Instances whose key waits for approval here. */
  pending: { id: string; name: string; fingerprint: string }[];
  /** Whether another instance said lately that this one waits for approval there. */
  awaiting: boolean;
  /** Instances paired here before the fortress that did not follow into it in time. */
  behind: { id: string; name: string; deployment: Deployment }[];
  /** This engine's own key, as the others list it. */
  fingerprint: string;
}

export type RelayMode = "project" | "own";

export interface RelayConfig {
  mode: RelayMode;
  relayUrl: string;
  /** The SOCKS5 proxy an own relay is reached through, "" for none. */
  relayProxy?: string;
  projectRelayUrl: string;
  connected: boolean;
  /** Whether this engine runs the relay of its group, which a phone never does. */
  serve: boolean;
  serveClients: number;
  canServe: boolean;
  /** The instance of the group whose served relay the phone calls over first, missing while it uses its own. */
  follows?: string;
  /** The instance whose self-hosted relay this one took over, missing for one chosen here. */
  from?: string;
  /** What the relay carried for the group today, missing when it names no daily limit. */
  usage?: RelayUsage;
}

/** A change to the relay setting: only what is given is stored. */
export interface RelayChange {
  mode?: RelayMode;
  relayUrl?: string;
  relayProxy?: string;
}

/** The words and the text for the QR code beside them. */
export interface Phrase {
  phrase: string;
  code: string;
}

/** Another instance as the overview shows it: its jobs once both sides approved each other, or why there are none. */
export interface OtherInstance {
  id: string;
  name: string;
  deployment: Deployment;
  /** The system it runs on, such as "Unraid" or "Windows 11", missing for one that does not say. */
  system?: string;
  /** The release it runs, missing for one that does not answer. */
  version?: string;
  address?: string;
  /** "locked" when it has a password and this one has none. */
  state: "ok" | "approve" | "waiting" | "locked" | "away" | "error";
  jobs?: Job[];
  /** Unix seconds, for one that is away. */
  lastSeen?: number;
  error?: string;
}

/** A backup another app handed back that opens only with the password it was made with. */
export interface WaitingBackup {
  app: string;
  device: string;
  at: string;
}

/** A job as the configuration file holds it. */
export interface JobConfig {
  /** Given by the engine and kept through a rename; the editor passes it on untouched. */
  id?: string;
  name: string;
  left: string;
  right: string;
  state?: string;
  schedule?: string;
  watch?: boolean;
  watchSettle?: string;
  runAtStart?: RunAtStart;
  /** The id of the job that starts once a run of this one ends well. */
  then?: string;
  /** The id of the group the job is listed in. */
  group?: string;
  /** One of JOB_COLORS or a mixed #rrggbb, for the job's card. */
  color?: string;
  /** When the engine first saved the job, which the list can sort by. */
  created?: string;
  disabled?: boolean;
  keepVersions?: number;
  reportOnly?: boolean;
  noTrash?: boolean;
  newerWins?: boolean;
  /** Keeps a file the job may not read or write from failing a run when it is left twice in a row. */
  ignoreDenied?: boolean;
  /** Lists both sides again after a run and carries what is still to do in one more pass. */
  checkAfterRun?: boolean;
  /** How long a run waits for a lost connection, as a Go duration. Missing means the engine's own. */
  reconnectFor?: string;
  exclude?: string[];
  include?: string[];
  noDefaultExcludes?: boolean;
  /** Shared lists whose patterns the job keeps out. */
  excludeSets?: string[];
  /** Shared lists whose patterns the job takes. */
  includeSets?: string[];
  direction?: string;
  /** "sync", "once", "mirror" or "move"; a two-way job only takes "sync". */
  mode?: string;
  quietPeriod?: string;
  /** Keeps a file on the source of a one-way job until it is this many days old. */
  minAgeDays?: number;
  modWindow?: string;
  /** What tells that a file changed: "auto", "size" or "content". Missing means auto. */
  compareBy?: string;
  transfers?: number;
  emptyDirs?: boolean;
  metadata?: boolean;
  /** Keeps symlinks on local and SFTP sides as symlinks. */
  links?: boolean;
  brakePercent?: number;
  changePercent?: number;
  /** The number of files on a side below which neither brake holds a run. */
  brakeFloor?: number;
  /** Holds a run when a side lists nothing. Missing means on. */
  emptyGuard?: boolean;
  /** Leaves every deletion until somebody ticks it in the preview. */
  confirmDeletes?: boolean;
  /**
   * The VPN of the settings every connection of the job's runs goes through,
   * by its id. A file from before there could be several says true.
   */
  vpn?: string | true;
  /** Keep the job's timed runs off mobile data and off a foreign network. */
  noMobile?: boolean;
  noRoaming?: boolean;
  /** The only wifis its timed runs start on. Missing means any. */
  wifis?: string[];
}

export interface Config {
  jobs: JobConfig[];
  groups?: JobGroup[];
  [key: string]: unknown;
}

export interface Run {
  ID: number;
  Job: string;
  Started: string;
  Finished: string;
  Copied: number;
  Moved: number;
  Trashed: number;
  Conflicts: number;
  /** The conflicts nobody chose a side for, so both versions stayed. An older engine does not say. */
  Undecided?: number;
  DirsMade: number;
  DirsRemoved: number;
  Unchanged: number;
  Skipped: number;
  Err: string;
  /** What kind of failure Err is, where the engine knows. */
  Failure?: Failure;
  /** The job had no trash, so the files it counts as Trashed are deleted for good. */
  NoTrash?: boolean;
  /** Somebody stopped the run, or the engine ended with it. It has no Err and did not finish. */
  Stopped?: boolean;
  StopReason?: string;
  /**
   * A run still going, listed only when asked for with `going`. Its id is
   * negative, its counts are what it has done so far and it has no end yet.
   */
  Running?: boolean;
  /** What the files the run copied hold together. An older engine does not say. */
  Bytes?: number;
}

/** One error from outside a run's files, with its secrets already left out by the engine. */
export interface SystemLine {
  ID: number;
  /** The last time it came, for a line that came several times in a row. */
  At: string;
  Source: "rclone" | "connection" | "integration";
  Text: string;
  Count: number;
}

/**
 * One path a run touched. Capitalised, since the engine sends this struct
 * without json tags.
 */
export interface Entry {
  Path: string;
  Kind: string;
  Side?: string;
  Note?: string;
  Size?: number;
  /** A skip's reason as a code with its values, which entryNote words. An older engine sends only the Note. */
  Code?: string;
  Vars?: Record<string, string>;
  /** When the run wrote the line. An older engine does not say. */
  At?: string;
}

/**
 * What one run did. `up` counts copies that landed on the right side and
 * `down` those on the left; moves are counted once, by their copy.
 */
/** One day of the history's statistics, as far as the phone draws it. */
export interface DayCount {
  /** The local day, as YYYY-MM-DD. */
  day: string;
  runs: number;
  failed: number;
}

export interface Tally {
  up: number;
  down: number;
  trashed: number;
  conflicts: number;
  /** The same deletions, split by the side they were removed from. */
  trashedLeft: number;
  trashedRight: number;
  /** How many lines of each kind the run wrote. An older engine sends none. */
  kinds?: Record<string, number>;
}

/** A log entry across runs, with the run and job it came from. Capitalised like Entry. */
export interface Touch extends Entry {
  Run: number;
  Job: string;
  /** The job's id, which outlasts a rename. An older engine sends none. */
  JobID?: string;
  When: string;
}

/**
 * Why the engine decided something: a code and its values to translate, and
 * `text`, the English fallback.
 */
export interface Reason {
  code: string;
  vars?: Record<string, string>;
  text: string;
}

export interface SideVersion {
  path: string;
  size: number;
  mod: string;
}

/** One proposed change in a plan. */
export interface Action {
  path: string;
  kind: string;
  from?: string;
  /** The side this lands on, not a path. */
  to?: string;
  /** Where a move renames the file. */
  side?: "left" | "right";
  reason: Reason;
  left?: SideVersion;
  right?: SideVersion;
  /** The answer the job gives a conflict by itself. */
  resolve?: "both" | "left" | "right";
}

export interface Plan {
  actions: Action[];
  dirs?: Action[];
  skipped?: Action[];
  unchanged: number;
  agreed: number;
  /** Files a one-way job keeps until they are old enough. An older engine does not say. */
  young?: number;
  /** The job deletes only what is ticked here. An older engine does not say. */
  confirmDeletes?: boolean;
}

/** Whether a job can work at all; the engine's sentence travels beside the code. */
export interface CheckReport {
  ok: boolean;
  findings: { code: string; vars?: Record<string, string>; text: string; fatal: boolean }[];
}

/** Where the two sides differ from what the record says about them. */
export interface VerifyReport {
  found: number;
  returned: number;
  truncated: boolean;
  findings: { code: string; path: string; vars?: Record<string, string>; text: string; invisible: boolean }[];
}

/**
 * The configured remotes, the products on offer, their backends, and the
 * backends no product covers, all in one answer.
 */
export interface Storage {
  remotes: Remote[];
  providers: Provider[];
  backends: Backend[];
  unlisted: Backend[];
}

/** Identical files on one side of a job. */
export interface Duplicates {
  groups: { hash: string; size: number; paths: string[]; wasted: number }[];
  /** What deleting the extra copies would return. */
  wasted: number;
  scanned: number;
  /** Candidates the target refused to hash, which leave the answer incomplete. */
  unhashable: number;
}

export interface Bin {
  job: string;
  side: string;
  store: string;
  dir: string;
  total: number;
  /** What the side holds in bytes, counting entries beyond those listed. */
  bytes: number;
  entries: TrashItem[];
  /** Fingerprints every entry; emptying sends it back. */
  mark: string;
}

/** One side in the listing across jobs, which says why a side could not be read. */
export interface TrashSide extends Bin {
  error?: string;
  /** The kind of failure the engine read from `error`, where it knows one. */
  failure?: Failure;
}

/**
 * A conflict a run kept both versions of that nobody has decided. Deciding
 * names it by `copy`, the set-aside version; `side` is where that version came
 * from (internal/web/conflicts.go).
 */
export interface OpenConflict {
  job: string;
  copy: string;
  plain: string;
  side: "left" | "right";
  at: string;
  left: SideVersion;
  right: SideVersion;
  /** The engine's reason code, such as changedBoth; missing for a copy set aside by an older build. */
  why?: string;
}

export type Keep = "left" | "right" | "both";

/** One target. `name` is its id, which a job's side writes before the colon; `label` is what it is called. */
export interface Remote {
  name: string;
  label?: string;
  type: string;
  /** The product behind the target and its logo, as the engine identifies
   *  them (internal/remotes/identify.go); absent when unknown. */
  provider?: string;
  mark?: string;
  settings: { key: string; value: string; secret: boolean }[];
}

export interface Provider {
  id: string;
  name: string;
  backend: string;
  group: string;
  mark?: string;
  auth?: string;
  authUrl?: string;
  urlHint?: string;
  addsPath?: boolean;
  preset?: Record<string, string>;
  [key: string]: unknown;
}

/** A test's verdict, as the engine answers a test of unsaved settings. */
export interface TryAnswer {
  ok: boolean;
  reason?: string;
  failure?: Failure;
  question?: SetupQuestion;
  hostKey?: string;
  hostKeyPin?: string;
  certificate?: RefusedCertificate;
}

/**
 * A choice rclone's setup leaves open, answered as the setting `name`
 * (internal/remotes/setup.go). One without choices, such as a two-factor
 * code, is typed in.
 */
export interface SetupQuestion {
  name: string;
  choices: { value: string; help: string }[];
}

export interface Backend {
  name: string;
  description?: string;
  options?: {
    name: string;
    help?: string;
    required?: boolean;
    essential?: boolean;
    secret?: boolean;
    /** rclone's kind of value; bool is a yes or no. */
    type?: string;
    default?: string;
  }[];
  /** A target can trust a server certificate no authority vouches for. */
  trustsCertificate?: boolean;
  /** The backend signs in with an OAuth token fetched outside ArrowLoop. */
  needsToken?: boolean;
  [key: string]: unknown;
}

export interface Usage {
  supported: boolean;
  total?: number;
  used?: number;
  free?: number;
  /**
   * Set when the target could not be reached, which tells that case apart
   * from a target that answered without reporting its size.
   */
  reason?: string;
}

/**
 * One file in a bin. `filed` is when the deleting run happened, or null when
 * its run id cannot be read. A path can be in the bin once per run, so
 * `runId` is part of its address.
 */
export interface TrashItem {
  path: string;
  runId: string;
  remote: string;
  size: number;
  filed: string | null;
  modified: string;
}

/**
 * One event from the engine's stream, the same shape web/src/lib/api.ts
 * reads. While the job is still being read, progress carries a `stage`, and
 * `total` is a guess or missing; once the plan exists it is exact.
 */
export interface RunEvent {
  job: string;
  /**
   * `group` names no job and says only that the pairing group changed. A
   * preview sends how far it has read as `previewing`, with the fields of a
   * progress event, and ends with `previewed`. `check` names no job either and
   * says that a check of files has started or ended.
   */
  phase: "started" | "progress" | "finished" | "moving" | "anomaly" | "group" | "previewing" | "previewed" | "device" | "check";
  error?: string;
  /** On "finished": a safety brake refused the run, which is a finding and no failure. */
  held?: boolean;
  /** On "anomaly": the id of a finding that is new and worth telling somebody. */
  told?: string;
  done?: number;
  total?: number;
  kind?: string;
  path?: string;
  /** The side the work lands on, or the side being read. */
  side?: string;
  /** What a finished step's line in the log says beyond its kind; see Entry.Note. */
  note?: string;
  stage?: "list" | "compare";
  /** The total is the last run's count, so this run may pass it. */
  guess?: boolean;
  /**
   * The files in transfer on a "moving" event; the engine omits an empty list
   * (internal/daemon/runner.go).
   */
  moving?: Moving[];
  /**
   * Files per second, sent on a "moving" event without rows when too many
   * small files pass to name them.
   */
  rate?: number;
  /** Bytes a second, on every "moving" event while anything moves at all. */
  speed?: number;
  /** How much of the run's plan is done, from 0 to 1, with the bytes across in files in transfer. */
  share?: number;
}

/**
 * One file in transfer, as rclone reports it; there are up to `transfers` at
 * once. `size` is -1 when the service does not report it.
 */
export interface Moving {
  path: string;
  bytes: number;
  size: number;
  side?: string;
}

export function failed(run: Run): boolean {
  return run.Err !== "";
}

/** Counts what a run changed, as opposed to what it compared. */
export function touched(run: Run): number {
  return run.Copied + run.Moved + run.Trashed + run.DirsMade + run.DirsRemoved;
}

export class EngineError extends Error {
  readonly status: number;
  /** A word the engine adds where the app should say it in its own words, and what that sentence fills in. */
  readonly code?: string;
  readonly values?: Record<string, string>;
  /** The kind of failure the engine named in its message (internal/failure). */
  readonly failure?: Failure;
  constructor(status: number, message: string, code?: string, values?: Record<string, string>, failure?: Failure) {
    super(message);
    this.status = status;
    this.code = code;
    this.values = values;
    this.failure = failure;
  }
}

/** A file for the import: its text, or base64 in data for one that is not text. */
export type ImportFile = { text: string; data?: string };

function importBody(file: ImportFile, password?: string): string {
  return JSON.stringify({ ...(file.data ? { data: file.data } : { file: file.text }), password });
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const text = await answer(path, init);
  return (text ? JSON.parse(text) : undefined) as T;
}

/** The body of the engine's answer as it came, empty for an answer without one. */
async function answer(path: string, init?: RequestInit): Promise<string> {
  let response: Response;
  try {
    response = await request(path, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  } catch (cause) {
    // Status 0: no connection, usually an engine that is still starting.
    throw new EngineError(0, String(cause));
  }
  if (!response.ok) {
    // The engine explains errors as {"error": "..."}.
    let detail = `HTTP ${response.status}`;
    let body: { error?: string; code?: string; values?: Record<string, string>; failure?: Failure } | undefined;
    try {
      body = await response.json();
      if (body?.error) detail = body.error;
    } catch {
      // Not JSON; the status is all there is.
    }
    throw new EngineError(response.status, detail, body?.code, body?.values, body?.failure ?? undefined);
  }
  return response.status === 204 ? "" : response.text();
}

const name = encodeURIComponent;

export const api = {
  /**
   * Reports whether our engine answers. The native probe has a timeout of its
   * own, so a polling caller still reaches its deadline.
   */
  alive: () => engine.answering(),

  jobs: () => call<Job[]>("/api/jobs"),
  /** The runs under way with how far each has got, for a screen that opened during one. */
  working: () => call<Working[]>("/api/working"),
  /** The registered drives, for naming one in the log. */
  volumes: () => call<{ volumes: { id: string; label: string }[] }>("/api/volumes"),
  /** `choice` holds the rows a preview showed to what they showed and names those turned around. */
  run: (job: string, choice?: FlipRun) =>
    call<void>(`/api/jobs/${name(job)}/run`, { method: "POST", ...(choice ? { body: JSON.stringify(choice) } : {}) }),
  stop: (job: string) => call<void>(`/api/jobs/${name(job)}/stop`, { method: "POST" }),
  /** A dry run: what would happen, without doing any of it. */
  /** Aborting the signal stops the preview, unless another screen waits for it too. */
  plan: (job: string, signal?: AbortSignal) => call<Plan>(`/api/jobs/${name(job)}/plan`, { signal }),
  check: (job: string) => call<CheckReport>(`/api/jobs/${name(job)}/check`, { method: "POST" }),
  verify: (job: string) => call<VerifyReport>(`/api/jobs/${name(job)}/verify`),
  /** Not across both sides, because a job's two sides are supposed to match. */
  duplicates: (job: string, side: "left" | "right") => call<Duplicates>(`/api/jobs/${name(job)}/duplicates/${side}`),
  forgetState: (job: string) => call<void>(`/api/jobs/${name(job)}/state`, { method: "DELETE" }),

  trash: (job: string, side: string) => call<Bin>(`/api/jobs/${name(job)}/trash/${side}`),
  /** Restores one file, addressed by path and run. */
  restoreTrash: (job: string, side: string, path: string, runId: string) =>
    call<void>(`/api/jobs/${name(job)}/trash/${side}/restore`, {
      method: "POST",
      body: JSON.stringify({ path, runId }),
    }),
  /** The trash of every job's two sides. */
  trashAll: () => call<{ sides: TrashSide[] }>("/api/trash"),
  /** Removes one trashed file for good. */
  deleteTrash: (job: string, side: string, path: string, runId: string) =>
    call<void>(`/api/jobs/${name(job)}/trash/${side}/delete`, {
      method: "POST",
      body: JSON.stringify({ path, runId }),
    }),
  /** Removes everything in one side's trash. */
  emptyTrash: (job: string, side: string, mark: string) =>
    call<{ entries: number }>(`/api/jobs/${name(job)}/trash/${side}/empty`, {
      method: "POST",
      body: JSON.stringify({ mark }),
    }),

  conflicts: () =>
    call<{ conflicts: OpenConflict[]; unread: { job: string; error: string; failure?: Failure }[] }>("/api/conflicts"),

  anomalies: () => call<FindingListing>("/api/anomalies"),
  /** Every job with how far its runs are learned, and its usual ranges once they are. */
  learning: () => call<JobLearning[]>("/api/anomalies/learning"),
  /** Answers a held job: "run" lets the refused change through as shown, "back" undoes it. `mark` names the change that was shown. */
  answerAnomaly: (id: string, answer: "run" | "back", mark?: string) =>
    call<void>(`/api/anomalies/${name(id)}/${answer}`, { method: "POST", ...(mark ? { body: JSON.stringify({ mark }) } : {}) }),
  /** A job's monthly check with the files its last one found, at most 500. */
  fileCheck: (job: string) => call<FileCheckReport>(`/api/jobs/${name(job)}/file-check`),
  acknowledgeAnomaly: (id: string) => call<void>(`/api/anomalies/${name(id)}/acknowledge`, { method: "POST" }),
  /**
   * Carries out choices on one job's conflicts; a 409 means the job is running.
   * A conflict whose files no longer match `left` and `right` is skipped.
   */
  decide: (job: string, decisions: { copy: string; keep: Keep; left: SideVersion; right: SideVersion }[]) =>
    call<{ run: Run }>(`/api/jobs/${name(job)}/conflicts`, {
      method: "POST",
      body: JSON.stringify({ decisions }),
    }),
  /** Both versions of one open conflict, named by its set-aside copy, to tell them apart before one is kept. */
  compareConflict: (job: string, copy: string) =>
    call<Comparison>(`/api/jobs/${name(job)}/conflicts/compare?copy=${encodeURIComponent(copy)}`),

  versions: (job: string, side: string) => call<Bin>(`/api/jobs/${name(job)}/versions/${side}`),
  restoreVersion: (job: string, side: string, path: string, runId: string) =>
    call<void>(`/api/jobs/${name(job)}/versions/${side}/restore`, {
      method: "POST",
      body: JSON.stringify({ path, runId }),
    }),

  /** The run log, newest first. `going` lists the runs still going among them. */
  history: (limit = 50, going = false) => call<Run[]>(`/api/history?limit=${limit}${going ? "&going=1" : ""}`),
  /** Runs and failures per day over the last `days` days, for one job or for all. */
  historyStats: (job?: string, days = 30) =>
    call<{ days: number; rows: DayCount[] }>(`/api/history/stats?days=${days}${job ? `&job=${name(job)}` : ""}`),
  jobHistory: (job: string, limit = 20, going = false) =>
    call<Run[]>(`/api/history?job=${name(job)}&limit=${limit}${going ? "&going=1" : ""}`),
  /** What one run did, path by path: the whole run, or with a limit its newest files and the lines about the run. */
  runEntries: (id: number, limit?: number) =>
    call<Entry[]>(`/api/history/${id}/entries${limit ? `?limit=${limit}` : ""}`),

  /** Counts what one run did, which a page of `runEntries` cannot. */
  runSummary: (id: number) => call<Tally>(`/api/history/${id}/summary`),

  /** Deletes the runs older than historyKeep, apart from each job's last run. */
  pruneHistory: () => call<{ runs: number }>("/api/history/prune", { method: "POST", body: "{}" }),

  /** The newest lines of the system log, newest first. */
  systemLog: (limit = 100) => call<SystemLine[]>(`/api/system-log?limit=${limit}`),

  /** Logs with their secrets and names taken out, as the bug report shows them. */
  scrubLogs: async (texts: string[]) =>
    (await call<{ texts: string[] }>("/api/diagnostics/scrub", { method: "POST", body: JSON.stringify({ texts }) })).texts,

  /** Every file the engine has touched, newest first, filtered by the engine. */
  log: (q: { job?: string; contains?: string; kinds?: string[]; limit?: number } = {}) => {
    // Built by hand, since React Native's URLSearchParams is incomplete.
    const ask = [`limit=${q.limit ?? 100}`];
    if (q.job) ask.push(`job=${name(q.job)}`);
    if (q.contains) ask.push(`q=${name(q.contains)}`);
    if (q.kinds?.length) ask.push(`kind=${name(q.kinds.join(","))}`);
    return call<Touch[]>(`/api/log?${ask.join("&")}`);
  },

  config: () => call<Config>("/api/config"),
  readSettings: () => call<EngineSettings>("/api/settings"),
  /** Merges the patch into the engine's settings, with the engine's reason when it refuses. */
  writeSettings: (patch: Record<string, unknown>) =>
    call<void>("/api/settings", { method: "PUT", body: JSON.stringify(patch) }),
  writeConfig: (config: Config) =>
    call<void>("/api/config", { method: "PUT", body: JSON.stringify(config) }),
  /** A list from the lists folder as its file reads, comments and blank lines too. */
  listText: (list: string) => call<{ name: string; text: string; file: string }>(`/api/lists/${name(list)}`),
  /** Writes a list file, or names the first line the engine cannot read. */
  saveList: (list: string, text: string) =>
    call<{ patterns: string[] }>(`/api/lists/${name(list)}`, { method: "PUT", body: JSON.stringify({ text }) }),
  /** Puts a whole saved configuration back, with the password its key is locked with. */
  restoreConfig: (doc: string, password: string) =>
    call<{ jobs: number }>("/api/config/restore", { method: "POST", body: JSON.stringify({ doc, password }) }),
  /** The backup from another app that waits for its password, null while none does. */
  waitingBackup: () => call<{ waiting: WaitingBackup | null }>("/api/config/waiting").then((got) => got.waiting),
  /** Puts that backup back. A refusal leaves everything as it was, the backup included. */
  restoreWaiting: (password: string) =>
    call<{ jobs: number }>("/api/config/waiting", { method: "POST", body: JSON.stringify({ password }) }),
  /** Throws that backup away here. The app that brought it keeps its own. */
  dropWaiting: () => call<void>("/api/config/waiting", { method: "DELETE" }),
  /** The setup as an automatic backup holds it, locked while a password is set. */
  backup: () => call<unknown>("/api/key/backup", { method: "POST" }).then((doc) => JSON.stringify(doc, null, 2)),
  /** How the install's key is kept. */
  key: () => call<AppKey>("/api/key"),
  /** Sets or changes the app's password, or removes it when next is empty. */
  setAppPassword: (current: string, next: string) =>
    call<AppKey>("/api/key/password", { method: "PUT", body: JSON.stringify({ current, password: next }) }),
  /** Makes new recovery codes in place of the ones before, for the app's password. */
  newKeyCodes: (current?: string) =>
    call<{ codes: string[] }>("/api/key/codes", { method: "POST", body: JSON.stringify({ current }) }),
  /** The password the engine waits for before it starts, or null once it runs. */
  waitsFor: () =>
    call<{ waitsFor?: StartSecret }>("/api/signin/v1/options").then(
      (got) => got.waitsFor ?? null,
      () => null,
    ),
  openStart: (what: StartSecret, secret: string) =>
    call<unknown>("/api/start-secret", { method: "POST", body: JSON.stringify({ for: what, secret }) }),
  /** Where the automatic backups go, which are there and how the last one went. */
  autoBackups: () => call<AutoBackups>("/api/config/backups"),
  /** One automatic backup as the file it is, for checkImport and a restore. */
  autoBackup: (file: string) => answer(`/api/config/backups/${name(file)}`),
  /** What importing a file would do. A locked ArrowLoop backup needs its password for that. Saves nothing. */
  checkImport: (file: ImportFile, password?: string) =>
    call<ImportPlan>("/api/import/check", { method: "POST", body: importBody(file, password) }),
  /** Adds what checkImport showed; the engine reads the file again. */
  applyImport: (file: ImportFile) =>
    call<ImportPlan>("/api/import", { method: "POST", body: importBody(file) }),
  /** Puts the jobs in this order and keeps it, for a job somebody moved. */
  orderJobs: (names: string[]) =>
    call<{ jobs: number }>("/api/jobs/order", { method: "PUT", body: JSON.stringify({ jobs: names }) }),
  /**
   * Writes the groups and where the list puts each job, in one go, since a
   * drop changes both. Without jobs it changes the groups alone.
   */
  saveGroups: (groups: JobGroup[], jobs: { job: string; group: string }[]) =>
    call<{ groups: JobGroup[] }>("/api/groups", { method: "PUT", body: JSON.stringify({ groups, jobs }) }),
  /** Runs a group's jobs one after another, stopping at the first that does not end well. */
  runGroup: (id: string) => call<{ group: string }>(`/api/groups/${name(id)}/run`, { method: "POST" }),

  storage: () =>
    call<Storage>("/api/remotes").then((got) => {
      learnTargets(got.remotes);
      return got;
    }),
  /**
   * Tests unsaved settings without writing anything
   * (internal/remotes/trycheck.go). `remote` names the target being edited, so
   * the engine can fill in the secrets the form left empty.
   */
  /**
   * hostKey is the fingerprint of the key an SFTP server was held to,
   * certificate the server certificate the test refused. With hostKeyPin the
   * test stopped before it signed in, until the settings name that key.
   */
  tryRemote: (type: string, settings: Record<string, string>, remote?: string) =>
    call<TryAnswer>("/api/remotes-check", {
      method: "POST",
      body: JSON.stringify({ type, settings, name: remote ?? "" }),
    }),
  /** Writes the target with this id. A label renames it and keeps the id, so its jobs keep their sides. */
  saveRemote: (remote: string, body: { type: string; settings: Record<string, string>; label?: string }) =>
    call<{ saved: string }>(`/api/remotes/${name(remote)}`, { method: "PUT", body: JSON.stringify(body) }),
  /** Adds a target called `label`; the engine makes its id and answers it as `saved`. */
  addRemote: (body: { label: string; type: string; settings: Record<string, string> }) =>
    call<{ saved: string }>("/api/remotes", { method: "POST", body: JSON.stringify(body) }),
  deleteRemote: (remote: string) =>
    call<void>(`/api/remotes/${name(remote)}`, { method: "DELETE" }),
  /** Reports whether the target answers; the explanation is in `reason`. */
  checkRemote: (remote: string) =>
    call<{ ok: boolean; unchecked?: boolean; relayOnly?: RelayOnly; reason?: string; failure?: Failure }>(`/api/remotes/${name(remote)}/check`, {
      method: "POST",
    }),
  aboutRemote: (remote: string) => call<Usage>(`/api/remotes/${name(remote)}/about`),

  /** The versions the engine is made of, for the Components card, and the system it runs on. */
  buildVersions: () => call<{ arrowloop: string; deployment?: string; system?: string } & Built>("/api/versions"),

  /** The engine build's version, whether it has a window, whether it can pair and whether it has the built-in VPN. */
  capabilities: () =>
    call<{ version: string; window: boolean; pairing?: boolean; vpn?: boolean }>("/api/capabilities"),

  /** The providers and the VPNs set up with them, and where each stands. A login never comes back. */
  vpn: () => call<VpnState>("/api/vpn"),
  addVpn: (provider: string, fields: Partial<Record<VpnField, string>>) =>
    call<{ id: string; state: VpnState }>("/api/vpn", { method: "POST", body: JSON.stringify({ provider, fields }) }),
  /** Changes a VPN's login. An empty field keeps what is stored. */
  saveVpn: (id: string, fields: Partial<Record<VpnField, string>>) =>
    call<VpnState>(`/api/vpn/${name(id)}`, { method: "PUT", body: JSON.stringify({ fields }) }),
  forgetVpn: (id: string) => call<VpnState>(`/api/vpn/${name(id)}`, { method: "DELETE" }),
  /** Sets the wifi networks on which the VPN's jobs connect directly. */
  trustVpnWifi: (id: string, names: string[]) =>
    call<VpnState>(`/api/vpn/${name(id)}/wifi`, { method: "PUT", body: JSON.stringify({ names }) }),
  /** Brings a VPN up as a run would, asks which address traffic leaves by, and takes it down. */
  testVpn: (id: string) =>
    call<{ ok: boolean; reason?: string; state: VpnState }>(`/api/vpn/${name(id)}/test`, { method: "POST" }),

  /** Where this engine stands in its group. Asking also greets the others, which is how two instances meet. */
  connect: () => call<ConnectInfo>("/api/connect"),
  /** Starts a group with a new phrase. The only answer that carries the words unasked. */
  makePhrase: () => call<Phrase & { info: ConnectInfo }>("/api/connect/activate", { method: "POST", body: "{}" }),
  joinGroup: (phrase: string) =>
    call<ConnectInfo>("/api/connect/join", { method: "POST", body: JSON.stringify({ phrase }) }),
  /** The phone's engine has no password, so the words come back without one. */
  revealPhrase: () => call<Phrase>("/api/connect/reveal", { method: "POST", body: "{}" }),
  leaveGroup: () => call<void>("/api/connect", { method: "DELETE" }),
  /** What the others call this phone; empty for the engine's host name. */
  renameInstance: (instance: string) =>
    call<ConnectInfo>("/api/connect", { method: "PUT", body: JSON.stringify({ name: instance }) }),
  approveMember: (id: string) => call<void>(`/api/connect/devices/${name(id)}/approve`, { method: "POST", body: "{}" }),
  refuseMember: (id: string) => call<void>(`/api/connect/devices/${name(id)}/refuse`, { method: "POST", body: "{}" }),
  /** Takes another instance out of the group on every instance of it. */
  removeMember: (id: string) => call<void>(`/api/connect/members/${name(id)}`, { method: "DELETE" }),
  fortress: () => call<FortressInfo>("/api/fortress"),
  /** Joins the fortress of a phrase. The paired instances follow by themselves. */
  joinFortress: (phrase: string) =>
    call<FortressInfo>("/api/fortress/join", { method: "POST", body: JSON.stringify({ phrase }) }),
  /** Shows the fortress phrase again, which asks for the password where one is set. */
  showFortressPhrase: (password = "") =>
    call<Phrase>("/api/fortress/phrase/show", { method: "POST", body: JSON.stringify({ password }) }),
  /** Gives the fortress a new phrase, behind the password as showing it is. */
  changeFortressPhrase: (password = "") =>
    call<Phrase & { left: FortressLeft[] }>("/api/fortress/phrase", { method: "POST", body: JSON.stringify({ password }) }),
  /** What the other apps of the fortress call this phone; empty for the engine's host name. */
  nameInFortress: (device: string) =>
    call<FortressInfo>("/api/fortress/device", { method: "PUT", body: JSON.stringify({ device }) }),
  setFortressPermission: (p: FortressPermission) =>
    call<FortressInfo>("/api/fortress/permissions", { method: "PUT", body: JSON.stringify(p) }),
  /** Leaves the fortress, and with it the pairing its phrase holds. */
  leaveFortress: () => call<FortressInfo>("/api/fortress", { method: "DELETE" }),
  /** Steps out of the fortress and keeps the pairing. The members keep its place. */
  stepOutOfFortress: () => call<FortressInfo>("/api/fortress/step-out", { method: "POST", body: "{}" }),
  /** Comes back into the fortress after stepping out, on the phrase it holds. */
  rejoinFortress: () => call<FortressInfo>("/api/fortress/rejoin", { method: "POST", body: "{}" }),
  relay: () => call<RelayConfig>("/api/relay/config"),
  saveRelay: (change: RelayChange) =>
    call<RelayConfig>("/api/relay/config", { method: "PUT", body: JSON.stringify(change) }),
  /** The other instances of the group with their jobs. */
  instances: () => call<OtherInstance[]>("/api/instances"),
  /** The folders another instance of the group shares. */
  instanceShares: (id: string) => call<Shared[]>(`/api/instances/${name(id)}/shares`),
  runOnInstance: (id: string, job: string) =>
    call<void>(`/api/instances/${name(id)}/jobs/${name(job)}/run`, { method: "POST" }),
  stopOnInstance: (id: string, job: string) =>
    call<void>(`/api/instances/${name(id)}/jobs/${name(job)}/stop`, { method: "POST" }),
  /** Opens a window on another instance, once that instance answered, and returns the path it goes by. */
  instanceWindow: (id: string) => call<{ path: string }>(`/api/remote/${name(id)}/window`, { method: "POST" }),

  /** Lists the folders inside a folder, the hidden ones too when asked; no path lists the roots. */
  browse: (path?: string, hidden?: boolean) =>
    call<{ path: string; parent: string; entries: { name: string; path: string }[] }>(
      `/api/browse${path ? `?path=${encodeURIComponent(path)}${hidden ? "&hidden=1" : ""}` : ""}`,
    ),
  /** Makes one folder; the engine refuses a name with a path separator. */
  makeDir: (parent: string, name: string) =>
    call<{ path: string }>("/api/browse/mkdir", {
      method: "POST",
      body: JSON.stringify({ parent, name }),
    }),
};

/**
 * Yields the data of each server-sent event from the engine, read over fetch
 * since React Native has no EventSource. It reads until the signal aborts.
 * `onOpen` is called once the engine has answered, before the first event.
 */
export async function* events(signal: AbortSignal, onOpen?: () => void): AsyncGenerator<string> {
  const response = await request("/api/events", { signal });
  if (!response.ok || !response.body) return;
  onOpen?.();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    // Events end with a blank line; a partial event stays in the buffer.
    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      const data = part
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .join("");
      if (data) yield data;
    }
  }
}
