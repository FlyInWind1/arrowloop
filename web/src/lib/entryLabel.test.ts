import { describe, expect, it } from 'vitest'

import type { Job, RunEntry, Volume } from './api'
import { de } from './i18n'
import {
  entryAction,
  entryLabel,
  entryNote,
  entryRoute,
  entryWay,
  groupWord,
  placeOf,
  placesOf,
  sideName,
  sideParts,
  runLine,
  transferLabel,
  unreadFolder,
} from './entryLabel'
import { learnTargets } from './targetLabels'

// The German table, so the test reads the phrases somebody asked for.
const t = (key: string, vars?: Record<string, string | number>) =>
  (de[key as keyof typeof de] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k] ?? ''))

const drives: Volume[] = [
  { id: 'a1b2', label: 'Backup-Platte', mount: 'E:\\', attached: true, lastSeen: null, path: 'E:\\' },
]

function job(left: string, right: string): Job {
  return {
    name: 'fotos',
    left,
    right,
    direction: 'both',
    schedule: '',
    watch: false,
    disabled: false,
    running: false,
    lastSuccess: null,
    recent: [],
  }
}

const spell = { lang: 'de', moment: (iso: string) => iso }

const entry = (Kind: string, Side: string): RunEntry => ({ Kind, Side, Path: 'a.jpg', Note: '', Size: 0 })

describe('where a side is', () => {
  it('keeps a Windows drive letter on this device, named by its folder', () => {
    expect(placeOf('C:\\Users\\jdp\\Fotos', drives)).toEqual({ kind: 'device', name: 'Fotos' })
  })

  it('names a target by what comes before the colon', () => {
    expect(placeOf('OpenCloud-Test:Fotos', drives)).toEqual({ kind: 'target', name: 'OpenCloud-Test' })
  })

  it('names a registered drive by its label', () => {
    expect(placeOf('volume:a1b2/Fotos', drives)).toEqual({ kind: 'drive', name: 'Backup-Platte' })
  })
})

describe('what happened to a file', () => {
  const cloud = job('/data/fotos', 'OpenCloud-Test:Fotos')

  it.each([
    ['copy', 'right', 'Nach OpenCloud-Test hochgeladen'],
    ['copy', 'left', 'Von OpenCloud-Test heruntergeladen'],
    ['trash', 'left', 'Lokal gelöscht'],
    ['trash', 'right', 'In OpenCloud-Test gelöscht'],
    ['skip', 'right', 'Upload fehlgeschlagen'],
    ['skip', 'left', 'Download fehlgeschlagen'],
    ['mkdir', 'right', 'Ordner in OpenCloud-Test angelegt'],
    ['vanished', 'left', 'Datei lokal vor dem Kopieren verschwunden'],
    ['vanished', 'right', 'Datei in OpenCloud-Test vor dem Kopieren verschwunden'],
  ])('%s on the %s side reads "%s"', (kind, side, want) => {
    expect(entryLabel(t, entry(kind, side), cloud, drives)).toBe(want)
  })

  it('copies between two drives by name', () => {
    expect(entryLabel(t, entry('copy', 'right'), job('/data', 'volume:a1b2/x'), drives)).toBe(
      'Nach Backup-Platte kopiert',
    )
  })

  it('names the folder when both sides are on this device', () => {
    const local = job('/mnt/user/testlinks', '/mnt/user/testrechts/')
    expect(entryLabel(t, entry('copy', 'right'), local, drives)).toBe('Nach testrechts kopiert')
    expect(entryLabel(t, entry('trash', 'left'), local, drives)).toBe('In testlinks gelöscht')
  })

  it('tells two folders of one name apart by the folder they are in', () => {
    const music = job('/sdcard/ArrowLoopTest/Handy/Musik', '/sdcard/ArrowLoopTest/Ablage/Musik')
    expect(entryLabel(t, entry('copy', 'right'), music, drives)).toBe('Nach Ablage/Musik kopiert')
    expect(entryLabel(t, entry('trash', 'left'), music, drives)).toBe('In Handy/Musik gelöscht')
  })

  it("calls the phone's storage roots by name rather than by their last folder", () => {
    expect(entryLabel(t, entry('copy', 'left'), job('/storage/emulated/0', '/storage/emulated/0/ALZiel'), drives)).toBe(
      'Nach Gerätespeicher kopiert',
    )
    expect(entryLabel(t, entry('copy', 'right'), job('/storage/emulated/0/DCIM', '/storage/1A2B-3C4D/'), drives)).toBe(
      'Nach SD-Karte kopiert',
    )
  })

  it('tells two folders on one target apart by the folder there', () => {
    expect(placesOf(job('cloud:a/Musik', 'cloud:b/Musik'), drives, t)).toEqual([
      { kind: 'target', name: 'cloud/a/Musik' },
      { kind: 'target', name: 'cloud/b/Musik' },
    ])
    expect(placesOf(job('cloud:', 'cloud:Musik'), drives, t)).toEqual([
      { kind: 'target', name: 'cloud' },
      { kind: 'target', name: 'cloud/Musik' },
    ])
  })

  it("copies from a drive onto this device by the drive's name", () => {
    expect(entryLabel(t, entry('copy', 'left'), job('/data', 'volume:a1b2/x'), drives)).toBe(
      'Von Backup-Platte kopiert',
    )
  })

  it('keeps the plain word for a postponed file, which has no side', () => {
    expect(entryLabel(t, entry('skip', ''), cloud, drives)).toBe(de['entry.skip'])
  })

  it('keeps the plain word once the job is gone', () => {
    expect(entryLabel(t, entry('copy', 'right'), undefined, drives)).toBe(de['entry.copy'])
  })
})

describe('what is happening to a file in transfer', () => {
  it('says which way it goes, as a finished copy does', () => {
    const cloud = job('/data/fotos', 'OpenCloud-Test:Fotos')
    expect(transferLabel(t, 'right', cloud, drives)).toBe('Wird nach OpenCloud-Test hochgeladen')
    expect(transferLabel(t, 'left', cloud, drives)).toBe('Wird von OpenCloud-Test heruntergeladen')
    expect(transferLabel(t, 'left', job('/data', 'volume:a1b2/x'), drives)).toBe('Wird von Backup-Platte kopiert')
    expect(transferLabel(t, 'right', job('/data/a/Musik', '/data/b/Musik'), drives)).toBe('Wird nach b/Musik kopiert')
  })

  it('keeps the verb alone without a side or a job', () => {
    expect(transferLabel(t, undefined, job('/data', 'cloud:x'), drives)).toBe('Wird kopiert')
    expect(transferLabel(t, 'right', undefined, drives)).toBe('Wird kopiert')
  })
})

describe('what the note adds', () => {
  const local = job('/mnt/user/testlinks', '/mnt/user/testrechts')
  const noted = (Kind: string, Side: string, Note: string, Path = 'a.jpg'): RunEntry => ({ Kind, Side, Path, Note, Size: 0 })

  it.each([
    ['a copy over a file', noted('copy', 'right', 'replaced'), 'In testrechts ersetzt'],
    ['a rename in one folder', noted('move', 'left', 'fotos/alt.jpg', 'fotos/neu.jpg'), 'In testlinks umbenannt'],
    ['a move into another folder', noted('move', 'left', 'alt/a.jpg', 'neu/a.jpg'), 'In testlinks verschoben'],
    ['a file that left for the other side', noted('move', 'left', 'relocated'), 'Nach testrechts verschoben'],
    ['a deletion into the bin', noted('trash', 'right', 'bin'), 'In testrechts in den Papierkorb'],
    ['a deletion from before the note', noted('trash', 'right', ''), 'In testrechts gelöscht'],
    ['a conflict nobody decided', noted('conflict', '', 'keep both'), 'Konflikt, beide Fassungen behalten'],
    ['a conflict decided for the left', noted('conflict', '', 'keep left'), 'Konflikt, Fassung aus testlinks behalten'],
    ['a file both sides already had', noted('record', '', ''), 'Auf beiden Seiten schon gleich'],
  ])('%s', (_, e, want) => {
    expect(entryLabel(t, e, local, drives)).toBe(want)
  })

  it('never falls back to a word that says nothing', () => {
    for (const kind of ['copy', 'move', 'trash', 'conflict', 'mkdir', 'rmdir', 'skip', 'record', 'unverified']) {
      expect(entryLabel(t, entry(kind, ''), local, drives)).not.toBe('erledigt')
    }
  })

  it('shows what the label cannot say and nothing it already does', () => {
    expect(entryNote(t, noted('copy', 'right', 'replaced'), spell)).toBeNull()
    expect(entryNote(t, noted('conflict', '', 'keep both'), spell)).toBeNull()
    expect(entryNote(t, noted('move', 'left', 'fotos/alt.jpg'), spell)).toBe('vorher fotos/alt.jpg')
    expect(entryNote(t, noted('skip', '', 'the file was busy'), spell)).toBe('the file was busy')
  })
})

describe('a folder a side could not read', () => {
  const folder = (Side: string, Note: string): RunEntry => ({ Kind: 'skip', Side, Path: 'claude/tmp/tmphqr9i89k', Note, Size: 0 })

  it.each([
    ['refused on a local side', job('V:\\', 'E:\\backup\\code'), folder('left', 'unreadable'), 'Ordner in V: nicht lesbar'],
    ['gone from a local side', job('V:\\', 'E:\\backup\\code'), folder('left', 'vanished'), 'Ordner in V: beim Lesen verschwunden'],
    ['refused here with a cloud on the other side', job('/data/fotos', 'OpenCloud-Test:Fotos'), folder('left', 'unreadable'), 'Ordner lokal nicht lesbar'],
    ['refused by the cloud', job('/data/fotos', 'OpenCloud-Test:Fotos'), folder('right', 'unreadable'), 'Ordner in OpenCloud-Test nicht lesbar'],
    ['without the job', undefined, folder('left', 'vanished'), 'Ordner beim Lesen verschwunden'],
  ])('%s', (_, j, e, want) => {
    expect(entryLabel(t, e, j, drives)).toBe(want)
  })

  it('says that nothing in it was touched rather than show the code', () => {
    expect(entryNote(t, folder('left', 'unreadable'), spell)).toBe(
      'Darin wurde auf keiner Seite etwas kopiert oder gelöscht. Der nächste Lauf versucht es wieder.',
    )
  })

  it('is told apart from a step that failed', () => {
    expect(unreadFolder(folder('left', 'vanished'))).toBe(true)
    expect(unreadFolder(folder('right', 'connection reset'))).toBe(false)
    expect(unreadFolder({ Kind: 'error', Side: 'left', Note: 'unreadable' })).toBe(false)
    expect(entryLabel(t, folder('right', 'connection reset'), job('/data', 'OpenCloud-Test:x'), drives)).toBe('Upload fehlgeschlagen')
  })
})

describe('what happened, without where', () => {
  // Two music folders, where the place in the label says nothing the paths
  // underneath do not.
  const music = job('D:\opencloud\musik', 'Z:\musik')
  const noted = (Kind: string, Note: string, Path = 'album/song.mp3'): RunEntry => ({ Kind, Side: 'right', Path, Note, Size: 0 })

  it('names only the action', () => {
    expect(entryAction(t, noted('copy', 'replaced'), music, drives)).toBe('Ersetzt')
    expect(entryAction(t, noted('copy', ''), music, drives)).toBe('Kopiert')
    expect(entryAction(t, noted('trash', ''), music, drives)).toBe('Gelöscht')
    expect(entryAction(t, noted('trash', 'bin'), music, drives)).toBe('In den Papierkorb')
    expect(entryAction(t, noted('mkdir', ''), music, drives)).toBe('Ordner angelegt')
  })

  it('tells a rename from a move by the folder', () => {
    expect(entryAction(t, noted('move', 'album/old.mp3'), music, drives)).toBe('Umbenannt')
    expect(entryAction(t, noted('move', 'other/song.mp3'), music, drives)).toBe('Verschoben')
    expect(entryAction(t, noted('move', 'relocated', 'song.mp3'), music, drives)).toBe('Verschoben')
  })

  it('keeps the full label where there is no single word', () => {
    expect(entryAction(t, noted('conflict', 'keep both'), music, drives)).toBe(de['entry.conflictBoth'])
  })
})

describe('a side as it reads', () => {
  it('names a drive by its label and keeps the folder on it', () => {
    expect(sideName('volume:a1b2/opencloud', drives)).toBe('Backup-Platte/opencloud')
    expect(sideName('volume:a1b2', drives)).toBe('Backup-Platte')
  })

  it('leaves a folder as written and puts a space after a target', () => {
    expect(sideName('D:\opencloud', drives)).toBe('D:\opencloud')
    expect(sideName('OpenCloud:Fotos', drives)).toBe('OpenCloud: Fotos')
  })
})

describe('a renamed target', () => {
  it('goes by its label wherever its id stands before the colon', () => {
    learnTargets([{ name: 'SFTP-1', label: 'SFTP Home Lab' }])
    try {
      expect(placeOf('SFTP-1:/home/user/folder', drives)).toEqual({ kind: 'target', name: 'SFTP Home Lab' })
      expect(sideName('SFTP-1:/home/user/folder', drives)).toBe('SFTP Home Lab: /home/user/folder')
      expect(entryLabel(t, entry('copy', 'right'), job('/home/jdp/Fotos', 'SFTP-1:/home'), drives)).toBe('Nach SFTP Home Lab hochgeladen')
      expect(entryRoute(entry('copy', 'right'), job('/home/jdp/Fotos', 'SFTP-1:/home'), drives)?.to).toBe('SFTP Home Lab: /home/a.jpg')
    } finally {
      learnTargets([])
    }
  })
})

describe('the heading over the files of one kind', () => {
  const noted = (Note: string): RunEntry => ({ Kind: 'trash', Side: 'right', Path: 'a.jpg', Note, Size: 0 })

  it('says the files went to the trash when they did', () => {
    expect(groupWord(t, 'trash', [noted('bin')])).toBe('In den Papierkorb')
  })

  it('says deleted when none of them went to the trash', () => {
    expect(groupWord(t, 'trash', [noted(''), noted('')])).toBe('Gelöscht')
  })

  it('keeps the plain word for every other kind', () => {
    expect(groupWord(t, 'copy', [entry('copy', 'right')])).toBe(t('entry.copy'))
  })

  it('asks the run whether the files went to the trash when none of them is at hand', () => {
    expect(groupWord(t, 'trash', [], { NoTrash: false })).toBe('In den Papierkorb')
    expect(groupWord(t, 'trash', [], { NoTrash: true })).toBe('Gelöscht')
  })
})

describe('which way a file went', () => {
  const noted = (Kind: string, Side: string, Note: string): RunEntry => ({ Kind, Side, Path: 'a.jpg', Note, Size: 0 })

  it('goes from the other side to the one a copy landed on', () => {
    expect(entryWay(entry('copy', 'right'))).toEqual({ from: 'left', to: 'right' })
    expect(entryWay(noted('copy', 'left', 'replaced'))).toEqual({ from: 'right', to: 'left' })
  })

  it('leaves the side a relocated file was on', () => {
    expect(entryWay(noted('move', 'left', 'relocated'))).toEqual({ from: 'left', to: 'right' })
  })

  it('crosses over for a folder made to match the other side', () => {
    expect(entryWay(entry('mkdir', 'left'))).toEqual({ from: 'right', to: 'left' })
  })

  it('stays on the side a deletion, a rename or a removed folder happened on', () => {
    expect(entryWay(noted('trash', 'right', 'bin'))).toEqual({ on: 'right' })
    expect(entryWay(entry('delete', 'left'))).toEqual({ on: 'left' })
    expect(entryWay(noted('move', 'right', 'old/a.jpg'))).toEqual({ on: 'right' })
    expect(entryWay(entry('rmdir', 'left'))).toEqual({ on: 'left' })
  })

  it('has none for a skip, a conflict or an entry without a side', () => {
    expect(entryWay(entry('skip', 'right'))).toBeNull()
    expect(entryWay(entry('conflict', ''))).toBeNull()
    expect(entryWay(entry('copy', ''))).toBeNull()
  })
})

describe('a line about the connection', () => {
  const line = (Code: string, Vars: Record<string, string>, Note: string): RunEntry => ({
    Kind: 'connection',
    Side: 'right',
    Path: '',
    Note,
    Size: 0,
    Code,
    Vars,
  })
  const job = { name: 'fotos', left: '/data/fotos', right: 'OpenCloud-Test:Fotos' }

  it('is named as one, whichever side it was about', () => {
    expect(entryLabel(t, line('connectionBack', {}, 'The connection is back, and the run carries on.'), job, drives)).toBe('Verbindung')
    expect(groupWord(t, 'connection', [])).toBe('Verbindung')
  })

  it('says what happened in the reader\'s language', () => {
    const retry = line('connectionRetry', { period: '20s', seconds: '20', attempt: '3', attempts: '6' }, 'Trying again in 20s, attempt 3 of 6.')
    expect(entryNote(t, retry, spell)).toMatch(/^Neuer Versuch in .+, Versuch 3 von 6\.$/)
    const lost = line('connectionLost', { error: 'i/o timeout' }, 'The connection was lost: i/o timeout.')
    expect(entryNote(t, lost, spell)).toBe('Die Verbindung ist abgerissen: i/o timeout.')
  })
})

describe('a line about how the run read both sides', () => {
  const line = (Kind: string, Code: string, Vars: Record<string, string>, Path = '', Side = ''): RunEntry => ({
    Kind,
    Side,
    Path,
    Note: 'the English note',
    Size: 0,
    Code,
    Vars,
  })
  const job = { name: 'fotos', left: '/data/fotos', right: 'OpenCloud-Test:Fotos' }
  const listed = line('list', 'listed', { side: 'right', files: '12345', period: '41.3s', seconds: '41.3' }, '', 'right')
  const read = line('compare', 'checksumRead', { period: '2.5s', seconds: '2.5' }, 'Urlaub/film.mp4')
  const compared = line('compare', 'compared', { checksums: '1', period: '3m0s', seconds: '180.0' })

  it('is named as a listing or a comparison', () => {
    expect(entryLabel(t, listed, job, drives)).toBe('Einlesen')
    expect(entryLabel(t, read, job, drives)).toBe('Vergleich')
    expect(groupWord(t, 'list', [])).toBe('Einlesen')
    expect(groupWord(t, 'compare', [])).toBe('Vergleich')
  })

  it('gives counts and times in the language of the reader', () => {
    expect(entryNote(t, listed, spell)).toBe('Dateien rechts: 12.345, eingelesen in 41,3 s.')
    expect(entryNote(t, line('compare', 'comparing', { files: '12350' }), spell)).toBe('Zu vergleichende Dateien: 12.350.')
    expect(entryNote(t, read, spell)).toBe('Für eine Prüfsumme ganz gelesen in 2,5 s.')
    expect(entryNote(t, compared, spell)).toBe('Fertig in 3 min. Für eine Prüfsumme gelesene Dateien: 1.')
  })

  it('belongs to the run rather than to a file, as a lost connection does', () => {
    expect([listed, read, compared].every(runLine)).toBe(true)
    expect(runLine(line('connection', 'connectionBack', {}))).toBe(true)
    expect(runLine(line('copy', '', {}, 'a.jpg', 'right'))).toBe(false)
  })
})

describe('the line about the check after a run', () => {
  const line = (Code: string, Vars: Record<string, string>, Note: string): RunEntry => ({
    Kind: 'check',
    Side: '',
    Path: '',
    Note,
    Size: 0,
    Code,
    Vars,
  })
  const job = { name: 'fotos', left: '/data/fotos', right: 'OpenCloud-Test:Fotos' }

  it('is named as one', () => {
    expect(entryLabel(t, line('afterCheckSame', {}, 'Checked both sides after the run: they match.'), job, drives)).toBe(
      'Prüfung nach dem Lauf',
    )
    expect(groupWord(t, 'check', [])).toBe('Prüfung nach dem Lauf')
  })

  it('says what it found in the reader\'s language, with the number written out', () => {
    const carried = line('afterCheckCarried', { count: '1200' }, 'Checked both sides after the run: one more pass carried what was still to do (1200), and they match now.')
    expect(entryNote(t, carried, spell)).toBe(
      'Beide Seiten nach dem Lauf geprüft: Ein weiterer Durchgang hat erledigt, was noch offen war (1.200), jetzt stimmen sie überein.',
    )
  })
})

describe('the line about a file written to while it was copied', () => {
  const line: RunEntry = {
    Kind: 'changing',
    Side: 'left',
    Path: 'logs/app.log',
    Note: 'The file was being written on the left while it was copied. The next run tries again.',
    Size: 0,
    Code: 'writtenWhileCopied',
    Vars: { side: 'left', runs: '1', details: '' },
  }
  const job = { name: 'fotos', left: '/data/fotos', right: 'OpenCloud-Test:Fotos' }

  it('is named for what happened to the file', () => {
    expect(entryLabel(t, line, job, drives)).toBe('Beim Kopieren beschrieben')
    expect(groupWord(t, 'changing', [])).toBe('Beim Kopieren beschrieben')
  })
})

describe('sideParts', () => {
  it('splits a side on a target into the folder there and the name of the target', () => {
    learnTargets([{ name: 'nas-1', label: 'NAS' }])
    try {
      expect(sideParts('nas-1:Fotos/Handy', drives, t)).toEqual({ folder: 'Fotos/Handy', place: 'NAS' })
      expect(sideParts('nas-1:/archiv/belege/', drives, t)).toEqual({ folder: 'archiv/belege', place: 'NAS' })
    } finally {
      learnTargets([])
    }
  })

  it('shows a whole target or drive as its root', () => {
    expect(sideParts('nas:', drives, t)).toEqual({ folder: '/', place: 'nas' })
    expect(sideParts('volume:a1b2/', drives, t)).toEqual({ folder: '/', place: 'Backup-Platte' })
  })

  it('leaves the storage root out of a folder on a phone and says when it is on the card', () => {
    expect(sideParts('/storage/emulated/0/DCIM/Camera', drives, t)).toEqual({ folder: 'DCIM/Camera', place: null })
    expect(sideParts('/storage/1A2B-3C4D/Musik', drives, t)).toEqual({ folder: 'Musik', place: 'SD-Karte' })
    expect(sideParts('/storage/emulated/0', drives, t)).toEqual({ folder: 'Gerätespeicher', place: null })
  })

  it('keeps any other folder on the device as written', () => {
    expect(sideParts('/daten/archiv', drives, t)).toEqual({ folder: '/daten/archiv', place: null })
    expect(sideParts('volume:a1b2/Fotos', drives, t)).toEqual({ folder: 'Fotos', place: 'Backup-Platte' })
  })
})
