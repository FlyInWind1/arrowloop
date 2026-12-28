import { describe, expect, it } from 'vitest'

import { en } from './i18n.data'
import { acrossDays, runLog, runLogName, stoppedText, type LoggedEntry } from './runLog'

const t = (key: keyof typeof en, vars?: Record<string, string | number>) =>
  en[key].replace(/\{(\w+)\}/g, (all, name: string) => String(vars?.[name] ?? all))

// Built from local times, since the export writes the reader's own clock.
const at = (h: number, m: number, s: number, day = 16) => new Date(2026, 10, day, h, m, s).toISOString()

const finished = {
  Job: 'Photos',
  Started: at(20, 27, 0),
  Finished: at(20, 27, 31),
  Err: '',
  Copied: 1,
  Moved: 0,
  Trashed: 1,
  Conflicts: 0,
  DirsMade: 2,
  DirsRemoved: 0,
  Unchanged: 120,
  Skipped: 3,
  Bytes: 1_650_000,
}

// The window's own wording stands apart from the headings, so a test can see which is which.
const word = (e: LoggedEntry) => ({ what: e.Note === 'gone' ? 'Upload failed' : `did ${e.Kind}`, note: e.Note ?? '' })

/** The lines of the text below its head and its totals. */
const body = (text: string) => text.split('\n\n').slice(2).join('\n\n')

describe('runLog', () => {
  it('heads the text with the job, both times, the length and how it ended', () => {
    const text = runLog(finished, [], t, 'en', word)
    expect(text.split('\n').slice(0, 6)).toEqual([
      'Job: Photos',
      'Started: 2026-11-16 20:27:00',
      'Ended: 2026-11-16 20:27:31',
      'Run time: 31 s',
      'Outcome: Completed',
      '',
    ])
  })

  it('adds up what the run did below the head', () => {
    const text = runLog(
      finished,
      [
        { Kind: 'compare', Path: '', Code: 'comparing', Vars: { files: '1204' } },
        { Kind: 'connection', Path: '', Side: 'right', Code: 'connectionLost', Vars: { error: 'reset' } },
        { Kind: 'connection', Path: '', Side: 'right', Code: 'connectionBack' },
        { Kind: 'connection', Path: '', Side: 'right', Code: 'connectionLost', Vars: { error: 'reset' } },
      ],
      t,
      'en',
      word,
    )
    expect(text.split('\n\n')[1]!.split('\n')).toEqual([
      'Copied: 1',
      'Moved: 0',
      'To the trash: 1',
      'Conflicts: 0',
      'Left for later: 3',
      'Folders made: 2',
      'Folders removed: 0',
      'Connection lost: 2',
      'Already the same on both sides: 120',
      'Files: 1,204',
      'Transferred: 1.6\u00a0MB',
    ])
  })

  it('leaves out the totals the run does not report', () => {
    const { Bytes: _, ...older } = finished
    const totals = runLog(older, [], t, 'en', word).split('\n\n')[1]!
    expect(totals).not.toContain('Transferred')
    expect(totals).not.toContain('Files:')
  })

  it('counts a run still going only as far as it got', () => {
    const text = runLog({ ...finished, Finished: '0001-01-01T00:00:00Z', Running: true, Unchanged: 0 }, [], t, 'en', word)
    expect(text.split('\n').slice(0, 4)).toEqual(['Job: Photos', 'Started: 2026-11-16 20:27:00', 'Ended: Running', ''])
    expect(text).not.toContain('Already the same')
  })

  it('writes each line with its time and its heading in front', () => {
    const text = runLog(
      finished,
      [
        { Kind: 'copy', Side: 'right', Path: 'Camera/a.jpg', At: at(20, 27, 4) },
        { Kind: 'skip', Path: 'Camera/b.jpg', Note: 'gone', At: at(20, 27, 9) },
      ],
      t,
      'en',
      word,
    )
    expect(body(text)).toBe(
      '20:27:04\t[Copied] did copy\tCamera/a.jpg\n20:27:09\t[Left alone] Upload failed\tCamera/b.jpg\tgone\n',
    )
  })

  it('keeps a name with line breaks and tabs in its own line and column', () => {
    const text = runLog(
      { ...finished, Job: 'Photos\nOutcome: fine' },
      [{ Kind: 'copy', Side: 'right', Path: 'a.jpg\n20:27:05\t[To the trash] gone\tb.jpg', Note: 'was\u2028c.jpg', At: at(20, 27, 4) }],
      t,
      'en',
      word,
    )
    expect(text.split('\n')[0]).toBe('Job: Photos\\u000aOutcome: fine')
    expect(body(text)).toBe('20:27:04\t[Copied] did copy\ta.jpg\\u000a20:27:05\\u0009[To the trash] gone\\u0009b.jpg\twas\\u2028c.jpg\n')
  })

  it('names the trash the way the run used it', () => {
    const bin = runLog(finished, [{ Kind: 'trash', Side: 'right', Path: 'x', Note: 'bin' }], t, 'en', word)
    expect(body(bin)).toContain('[To the trash]')
    const gone = runLog({ ...finished, NoTrash: true }, [{ Kind: 'trash', Side: 'right', Path: 'x' }], t, 'en', word)
    expect(body(gone)).toContain('[Deleted]')
  })

  it('says a heading once where the line has nothing more to add', () => {
    const text = runLog(
      finished,
      [{ Kind: 'list', Path: '', Note: 'Files on the left: 2, listed in 0.1 s.', At: at(20, 27, 1) }],
      t,
      'en',
      (e) => ({ what: 'Listing', note: e.Note ?? '' }),
    )
    expect(body(text).startsWith('20:27:01\t[Listing]\t\tFiles on the left: 2, listed in 0.1 s.\n')).toBe(true)
  })

  it('keeps only the line when it begins with its heading', () => {
    const text = runLog(
      finished,
      [{ Kind: 'trash', Side: 'right', Path: 'note-5.txt', Note: 'bin', At: at(20, 27, 2) }],
      t,
      'en',
      () => ({ what: 'To the trash in NAS', note: '' }),
    )
    expect(body(text)).toBe('20:27:02\t[To the trash in NAS]\tnote-5.txt\n')
  })

  it('writes a heading the line repeats with its own capital', () => {
    const text = runLog(
      finished,
      [{ Kind: 'skip', Path: 'b.jpg', Note: 'gone', At: at(20, 27, 3) }],
      t,
      'en',
      () => ({ what: 'left alone', note: '' }),
    )
    expect(body(text)).toBe('20:27:03\t[Left alone]\tb.jpg\n')
  })

  it('dates every line of a run that went past midnight', () => {
    const text = runLog(
      { ...finished, Started: at(23, 59, 50), Finished: at(0, 0, 10, 17) },
      [
        { Kind: 'copy', Path: 'a.jpg', At: at(23, 59, 55) },
        { Kind: 'copy', Path: 'b.jpg', At: at(0, 0, 5, 17) },
      ],
      t,
      'en',
      word,
    )
    expect(body(text)).toBe('2026-11-16 23:59:55\t[Copied] did copy\ta.jpg\n2026-11-17 00:00:05\t[Copied] did copy\tb.jpg\n')
  })

  it('starts a line an older engine kept without a time with its heading', () => {
    const text = runLog(finished, [{ Kind: 'copy', Path: 'a.jpg' }], t, 'en', word)
    expect(body(text)).toBe('[Copied] did copy\ta.jpg\n')
  })

  it('gives a failed run its failure as the outcome', () => {
    const text = runLog({ ...finished, Err: 'the right side is full' }, [], t, 'en', word)
    expect(text).toContain('\nOutcome: The engine reported: the right side is full\n')
    expect(text).not.toContain('nothing to do')
  })

  it('gives a stopped run its own outcome', () => {
    const text = runLog({ ...finished, Stopped: true }, [], t, 'en', word)
    expect(text).toContain('\nOutcome: Stopped before it finished.\n')
  })

  it('says so when a finished run found nothing to do', () => {
    expect(runLog(finished, [], t, 'en', word).endsWith('\n\nThis run found nothing to do.\n')).toBe(true)
  })

  it('still says a run found nothing to do when it only read both sides', () => {
    const text = runLog(finished, [{ Kind: 'list', Path: '', Note: 'listed' }], t, 'en', word)
    expect(text.endsWith('\n[Listing] did list\t\tlisted\nThis run found nothing to do.\n')).toBe(true)
  })
})

describe('acrossDays', () => {
  it('tells a run that stayed within one day from one that went past midnight', () => {
    expect(acrossDays(at(20, 0, 0), [at(20, 1, 0), undefined, at(23, 59, 59)])).toBe(false)
    expect(acrossDays(at(23, 59, 0), [at(0, 0, 1, 17)])).toBe(true)
  })
})

describe('runLogName', () => {
  it('names the file after the job and the start', () => {
    expect(runLogName(finished)).toBe('arrowloop-Photos-2026-11-16_202700.txt')
  })

  it('keeps only characters every file system takes', () => {
    expect(runLogName({ ...finished, Job: 'Fotos: Urlaub/Ägäis *2*' })).toBe(
      'arrowloop-Fotos-Urlaub-Ägäis-2-2026-11-16_202700.txt',
    )
  })
})

describe('stoppedText', () => {
  it('names what stopped the run', () => {
    expect(stoppedText({ Stopped: true, StopReason: 'paused' }, t)).toBe(en['history.stopped.paused'])
    expect(stoppedText({ Stopped: true, StopReason: 'ending' }, t)).toBe(en['history.stopped.ending'])
  })

  it('keeps the plain sentence for a run recorded without a reason', () => {
    expect(stoppedText({ Stopped: true }, t)).toBe(en['history.stopped'])
    expect(stoppedText({ Stopped: true, StopReason: 'somethingNew' }, t)).toBe(en['history.stopped'])
  })

  it('puts the reason in the outcome of the saved log', () => {
    const text = runLog({ ...finished, Stopped: true, StopReason: 'byHand' }, [], t, 'en', word)
    expect(text).toContain(`Outcome: ${en['history.stopped.byHand']}`)
  })
})
