import { bytes } from './bytes.ts'
import { capitalized } from './capitalized.ts'
import { groupWord, runLine } from './entryLabel.ts'
import { failureLine, type Failure } from './failure.ts'
import type { Translate, TranslationKey } from './i18n.data'
import { runLength } from './runLength.ts'

// Only the fields read here, so the phone can share this file with its own Run type.
type LoggedRun = {
  Job: string
  Started: string
  Finished: string
  Err: string
  Failure?: Failure
  Running?: boolean
  Stopped?: boolean
  StopReason?: string
  Copied: number
  Moved: number
  Trashed: number
  Conflicts: number
  DirsMade: number
  DirsRemoved: number
  Unchanged: number
  Skipped: number
  NoTrash?: boolean
  Bytes?: number
}

/** One line of a run as the engine sends it, with the time it was written where the engine kept one. */
export type LoggedEntry = {
  Kind: string
  Side?: string
  Path: string
  Note?: string
  Code?: string
  Vars?: Record<string, string>
  At?: string
}

/** A line in the words the run window gives it: its label, and its note or nothing. */
export type Worded = { what: string; note: string }

const STOPPED: Record<string, TranslationKey> = {
  byHand: 'history.stopped.byHand',
  paused: 'history.stopped.paused',
  removed: 'history.stopped.removed',
  ending: 'history.stopped.ending',
}

/** What a stopped run says about its end, with what stopped it where the engine recorded that. */
export function stoppedText(run: Pick<LoggedRun, 'Stopped' | 'StopReason'>, t: Translate): string {
  return t((run.StopReason && STOPPED[run.StopReason]) || 'history.stopped')
}

// Codepoints rather than escapes: a tab mangled into a space still looks right
// but breaks the columns.
const TAB = String.fromCharCode(9)
const NEWLINE = String.fromCharCode(10)

// A file or job name may hold the characters that separate lines and columns.
const oneLine = (text: string) =>
  text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))

const pad = (n: number) => String(n).padStart(2, '0')
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const time = (d: Date, colon = ':') => [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(colon)

/** A moment on the reader's clock, written the same in every language so a log reads anywhere. */
function stamp(iso: string, between = ' ', colon = ':'): string {
  const d = new Date(iso)
  return day(d) + between + time(d, colon)
}

/** How a line's time is spelled on screen: to the second, with the day and month where the run went past midnight. */
export function lineClock(dated: boolean): Intl.DateTimeFormatOptions {
  const clock = { hour: '2-digit', minute: '2-digit', second: '2-digit' } as const
  return dated ? { day: '2-digit', month: '2-digit', ...clock } : clock
}

/** Whether a run's lines fall on more than one day of the reader's clock, so each needs its date. */
export function acrossDays(started: string, times: (string | undefined)[]): boolean {
  const first = day(new Date(started))
  return times.some((at) => at !== undefined && day(new Date(at)) !== first)
}

/**
 * What a run did in figures, one per line: its own counts, and what only its
 * lines know, how often a connection was lost and how many files it compared.
 * A run still going has not yet counted the files it left as they were.
 */
function totals(run: LoggedRun, entries: LoggedEntry[], t: Translate, lang: string): string[] {
  const number = new Intl.NumberFormat(lang)
  const lost = entries.filter((e) => e.Code === 'connectionLost').length
  const figures: [TranslationKey, string][] = [
    ['history.fig.copied', number.format(run.Copied)],
    ['history.fig.moved', number.format(run.Moved)],
    [run.NoTrash ? 'history.fig.deleted' : 'history.fig.trashed', number.format(run.Trashed)],
    ['history.fig.conflicts', number.format(run.Conflicts)],
    ['history.fig.left', number.format(run.Skipped)],
    ['history.fig.dirsMade', number.format(run.DirsMade)],
    ['history.fig.dirsRemoved', number.format(run.DirsRemoved)],
    ['history.fig.connectionLost', number.format(lost)],
  ]
  if (!run.Running) figures.push(['entry.record', number.format(run.Unchanged)])
  const compared = entries.find((e) => e.Code === 'comparing')?.Vars?.files
  if (compared !== undefined) figures.push(['history.fig.files', number.format(Number(compared))])
  if (run.Bytes !== undefined) figures.push(['history.fig.bytes', bytes(run.Bytes, lang)])
  return figures.map(([key, value]) => `${t(key)}: ${value}`)
}

/**
 * A run's window as plain text to copy, save or send: a head naming the job,
 * its times, length and outcome, the run's totals, then one tab-separated
 * line for each thing the run did or met, in order. Each line starts with the
 * time it was written and the heading the phone files it under, so a long log
 * can be searched for one kind of line.
 */
export function runLog<E extends LoggedEntry>(
  run: LoggedRun,
  entries: E[],
  t: Translate,
  lang: string,
  word: (e: E) => Worded,
): string {
  const head = [`${t('list.head.job')}: ${oneLine(run.Job)}`, `${t('history.started')}: ${stamp(run.Started)}`]
  if (run.Running) {
    head.push(`${t('history.ended')}: ${t('status.running')}`)
  } else {
    head.push(`${t('history.ended')}: ${stamp(run.Finished)}`)
    const length = runLength(run, t, lang)
    if (length) head.push(`${t('overview.duration')}: ${length}`)
    const outcome = run.Err
      ? failureLine(run.Err, run.Failure, t, lang)
      : run.Stopped
        ? stoppedText(run, t)
        : t('history.ok')
    head.push(`${t('history.outcome')}: ${oneLine(outcome)}`)
  }
  const dated = acrossDays(run.Started, entries.map((e) => e.At))
  const headings = new Map<string, string>()
  const heading = (kind: string) => {
    let said = headings.get(kind)
    if (said === undefined) {
      said = capitalized(groupWord(t, kind, entries.filter((e) => e.Kind === kind), run), lang)
      headings.set(kind, said)
    }
    return said
  }
  const body = entries.map((e) => {
    const { what, note } = word(e)
    const group = heading(e.Kind)
    // A line that starts with its heading, such as a line about the run or
    // "To the trash in NAS", would read it twice.
    const label = what.toLocaleLowerCase(lang).startsWith(group.toLocaleLowerCase(lang))
      ? `[${group}${what.slice(group.length)}]`
      : `[${group}] ${what}`
    const cells = note ? [label, e.Path, note] : [label, e.Path]
    if (e.At) cells.unshift(dated ? stamp(e.At) : time(new Date(e.At)))
    return cells.map(oneLine).join(TAB)
  })
  if (entries.every(runLine) && !run.Running && !run.Err && !run.Stopped) body.push(t('history.nothing'))
  return [...head, '', ...totals(run, entries, t, lang), '', ...body].join(NEWLINE) + NEWLINE
}

/** A file name for a run's log, from the job and the start, in characters every file system takes. */
export function runLogName(run: Pick<LoggedRun, 'Job' | 'Started'>): string {
  const job = run.Job.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '') || 'run'
  return `arrowloop-${job}-${stamp(run.Started, '_', '')}.txt`
}
