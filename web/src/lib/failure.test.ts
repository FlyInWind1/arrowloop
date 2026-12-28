import { describe, expect, it } from 'vitest'

import { failureLine, failureSentences, sayFailure } from './failure'
import { de, en, type Translate, type Translations } from './i18n.data'

function tIn(table: Translations): Translate {
  return (key, vars) =>
    Object.entries(vars ?? {}).reduce((said, [name, value]) => said.replaceAll(`{${name}}`, String(value)), table[key])
}

const tooFull =
  'not enough room on the destination: the right side reports 16384 bytes free and this job would write at least 31649416331'
const space = { code: 'notEnoughSpace', params: { side: 'right', free: '16384', needed: '31649416331' } }

describe('a failed run in words', () => {
  it('says why there was no room, with its figures in the language', () => {
    expect(sayFailure(tooFull, space, tIn(de), 'de')).toEqual({
      said: 'Am Zielort (rechts) sind 16\u00a0KB frei, dieser Auftrag würde mindestens 29\u00a0GB schreiben.',
    })
    expect(sayFailure(tooFull, space, tIn(en), 'en').said).toBe(
      'The destination (right) has 16\u00a0KB free, and this job would write at least 29\u00a0GB.',
    )
  })

  it('names the side it could not reach', () => {
    const failure = { code: 'unreachable', params: { side: 'left' } }
    expect(sayFailure('left side "nas:photos": connection refused', failure, tIn(de), 'de').said).toBe(
      'Die linke Seite war nicht erreichbar.',
    )
  })

  it('names the folder that does not exist where the engine found it', () => {
    const raw =
      'the left side could not be listed: list local: failed to open directory "Fotos": open /storage/1234-ABCD/Fotos: no such file or directory'
    const failure = { code: 'notFound', params: { side: 'left', path: '/storage/1234-ABCD/Fotos' } }
    expect(sayFailure(raw, failure, tIn(en), 'en').said).toBe('The folder /storage/1234-ABCD/Fotos does not exist.')
    expect(sayFailure(raw, { code: 'notFound', params: { side: 'left' } }, tIn(en), 'en').said).toBe(
      en['failure.notFound.left'],
    )
  })

  it('names the field to lower for an FTP server out of logins as the target form does', () => {
    const locales = import.meta.glob<{ default: Translations }>('./locales/*.ts', { eager: true })
    for (const table of [en, de, ...Object.values(locales).map((m) => m.default)]) {
      for (const params of [undefined, { side: 'left' }, { side: 'right' }]) {
        const failure = { code: 'tooManyLogins', params }
        expect(sayFailure('421 "Maximum login limit has been reached."', failure, tIn(table), 'en').said).toContain(
          table['opt.connections'],
        )
      }
    }
  })

  it('says a sign-in rclone cannot make by itself needs the password again', () => {
    const raw = 'mnemonic is required - please run: rclone config reconnect :internxt,email=me@example.invalid:'
    expect(failureLine(raw, { code: 'signInAgain' }, tIn(en), 'en')).toBe(en['failure.signInAgain'])
    expect(failureLine(raw, { code: 'signInAgain', params: { side: 'right' } }, tIn(de), 'de')).toBe(de['failure.signInAgain'])
  })

  it('asks for a new sign-in on the side whose provider would not renew it', () => {
    const raw =
      "right side \"gdrive:\": couldn't find root directory ID: couldn't fetch token: invalid_client: if you're using your own client id/secret, make sure they're properly set up following the docs"
    const failure = { code: 'signInNotRenewed', params: { side: 'right' } }
    expect(failureLine(raw, failure, tIn(en), 'en')).toBe(en['failure.signInNotRenewed.right'])
    expect(failureLine(raw, { code: 'signInNotRenewed' }, tIn(de), 'de')).toBe(de['failure.signInNotRenewed'])
  })

  it('tells a refused two-factor code from a wrong password', () => {
    const raw = 'login failed: failed to access: access: Wrong 2-factor auth code (status 401)'
    expect(sayFailure(raw, { code: 'twoFactorRefused' }, tIn(en), 'en').said).toMatch(/two-factor code was not accepted/)
  })

  it('asks for a password or a key on a target saved with neither', () => {
    const raw = "the right side could not be opened: couldn't connect to ssh-agent: SSH agent requested but SSH_AUTH_SOCK not-specified"
    expect(failureLine(raw, { code: 'noCredentials', params: { side: 'right' } }, tIn(en), 'en')).toBe(en['failure.noCredentials'])
  })

  it('keeps what a command printed under its sentence', () => {
    const failure = { code: 'beforeFailed', params: { output: 'exit status 2' } }
    expect(failureLine('the command before the run failed, so the run did not start: exit status 2', failure, tIn(en), 'en')).toBe(
      'The command before the run failed, so the run did not start. exit status 2',
    )
  })

  it("leaves the VPN's own English off the one-line failure", () => {
    const failure = { code: 'vpnDown', params: { output: 'WireGuard: vpn: resolve vpn.example.net: no such host' } }
    const raw = `the VPN did not come up, so the run did not start: ${failure.params.output}`
    expect(failureLine(raw, failure, tIn(de), 'de')).toBe(de['failure.vpnDown'])
  })

  it('says a VPN that did not come up for a look at the sides without calling it a run', () => {
    const failure = { code: 'vpnUnreached', params: { output: 'WireGuard: no handshake with 203.0.113.9:51820 within 45s' } }
    const raw = `the VPN did not come up, so the job's sides could not be reached: ${failure.params.output}`
    expect(failureLine(raw, failure, tIn(en), 'en')).toBe(en['failure.vpnUnreached'])
    expect(en['failure.vpnUnreached']).not.toMatch(/run/)
  })

  it("says which side refused the trash, without the backend's English", () => {
    const raw = 'the trash cannot be kept on the right side: mkdir "/.arrowloop" failed: permission denied'
    expect(sayFailure(raw, { code: 'trashRefused', params: { side: 'right' } }, tIn(de), 'de')).toEqual({
      said: de['failure.trashRefused.right'],
    })
  })

  it('names the shared folder its app keeps locked, without the engine\'s English', () => {
    const raw = 'list Apps: error listing "": sftp: "the shared folder Vault is locked in the app that shares it" (SSH_FX_FAILURE)'
    const locked = { code: 'folderLocked', params: { folder: 'Vault' } }
    expect(sayFailure(raw, locked, tIn(de), 'de')).toEqual({ said: de['failure.folderLocked'].replace('{folder}', 'Vault') })
    expect(sayFailure(raw, locked, tIn(en), 'en').said).toContain('Vault')
  })

  it('names the two drives that carry one marker', () => {
    const twins = { code: 'twinDrives', params: { drive: 'Backup', one: 'E:\\', other: 'F:\\' } }
    const { said } = sayFailure('two attached drives', twins, tIn(de), 'de')
    for (const part of ['Backup', 'E:\\', 'F:\\']) expect(said).toContain(part)
  })

  it('names the field that still holds the placeholder of a hidden value', () => {
    const hidden = { code: 'typeInFull', params: { field: 'url' } }
    expect(failureLine('url: ******** stands for a saved value', hidden, tIn(de), 'de')).toBe(
      de['targets.typeInFull'].replace('{field}', 'url'),
    )
  })

  it('shows how to quote a value Windows would read as a command', () => {
    const unquoted = { code: 'valueUnquoted', params: { name: 'ARROWLOOP_LEFT' } }
    expect(sayFailure('ARROWLOOP_LEFT holds one of &', unquoted, tIn(en), 'en').said).toContain('"%ARROWLOOP_LEFT%"')
  })

  it("says a relay without bridges without the engine's English", () => {
    const raw = 'failed to open source object: the relay of this group is too old to carry files'
    expect(sayFailure(raw, { code: 'noBridges' }, tIn(de), 'de')).toEqual({ said: de['failure.noBridges'] })
  })

  it("says the relay's limit without the engine's English", () => {
    const raw = 'failed to open source object: the relay has carried all it allows for this group today or for everyone this month'
    expect(sayFailure(raw, { code: 'relayLimit' }, tIn(de), 'de')).toEqual({ said: de['failure.relayLimit'] })
  })

  it('says a run the relay refused at the start in German, as the run records it', () => {
    const raw =
      'the relay has carried all it allows for this group today or for everyone this month, so files to and from the paired device wait until it carries again or until the two devices reach each other directly'
    expect(sayFailure(raw, { code: 'relayLimit' }, tIn(de), 'de')).toEqual({ said: de['failure.relayLimit'] })
  })

  it('names the files left for later twice under its sentence', () => {
    const failure = { code: 'leftTwice', params: { output: 'photo.jpg (copy failed)' } }
    expect(sayFailure('left for later in two runs in a row: photo.jpg (copy failed)', failure, tIn(de), 'de')).toEqual({
      said: 'Einige Dateien ließen sich zwei Läufe hintereinander nicht übertragen. Die Liste des Laufs zeigt, welche und warum.',
      engine: 'photo.jpg (copy failed)',
    })
  })

  const pipe = {
    path: 'status.fifo',
    code: 'unsupported',
    vars: { kind: 'named pipe', side: 'left' },
    text: 'On the left there is named pipe, which this engine does not carry.',
  }
  const twiceRaw = `left for later in two runs in a row: status.fifo (${pipe.text}); and 2 more`

  it('says the files left for later twice in the language, from their codes', () => {
    const failure = { code: 'leftTwice', params: { output: `status.fifo (${pipe.text}); and 2 more` }, twice: { files: [pipe], more: 2 } }
    expect(sayFailure(twiceRaw, failure, tIn(de), 'de')).toEqual({
      said: de['failure.leftTwice'],
      files: [
        'status.fifo: Links liegt eine benannte Pipe. So etwas nimmt dieser Dienst nicht mit.',
        'Weitere liegen gelassene Dateien: 2.',
      ],
    })
    expect(failureLine(twiceRaw, failure, tIn(de), 'de')).toBe(
      `${de['failure.leftTwice']} status.fifo: Links liegt eine benannte Pipe. So etwas nimmt dieser Dienst nicht mit. Weitere liegen gelassene Dateien: 2.`,
    )
  })

  it('names the option that lets files ArrowLoop may not access pass, where it would', () => {
    const nomedia = {
      path: 'Android/data/.nomedia',
      code: 'stepFailed',
      vars: { what: 'copy', error: 'failed to open source object: open /storage/1234-ABCD/Android/data/.nomedia: no such file or directory' },
      text: 'Copy failed.',
    }
    const failure = { code: 'leftTwice', twice: { files: [nomedia], denied: true } }
    for (const table of [en, de]) {
      const { said } = sayFailure(twiceRaw, failure, tIn(table), 'de')
      expect(said.startsWith(table['failure.leftTwice'])).toBe(true)
      expect(said).toContain(table['edit.ignoreDenied'])
    }
    expect(sayFailure(twiceRaw, { code: 'leftTwice', twice: { files: [pipe] } }, tIn(de), 'de').said).toBe(de['failure.leftTwice'])
  })

  it("keeps the engine's English for a file whose reason this build has no words for", () => {
    const newer = { path: 'odd.bin', code: 'fromTheFuture', text: 'A reason from a newer engine.' }
    const failure = { code: 'leftTwice', twice: { files: [newer] } }
    // Both surfaces hand back the key itself for a sentence they do not have.
    const t: Translate = (key, vars) => (key in de ? tIn(de)(key, vars) : key)
    expect(sayFailure(twiceRaw, failure, t, 'de').files).toEqual(['odd.bin: A reason from a newer engine.'])
  })

  it("shows an error it has no words for as the engine's own, under a lead", () => {
    expect(sayFailure('something nobody planned for', undefined, tIn(de), 'de')).toEqual({
      said: 'Meldung des Motors:',
      engine: 'something nobody planned for',
    })
  })

  it("falls back to the engine's words for a kind this version does not know", () => {
    expect(sayFailure('raw', { code: 'fromTheFuture' }, tIn(en), 'en').engine).toBe('raw')
  })

  it('hands the desktop the sentences a notification can say without figures', () => {
    const said = failureSentences(tIn(de))
    expect(said['permissionDenied.right']).toBe(de['failure.permissionDenied.right'])
    expect(said.permissionDenied).toBe(de['failure.permissionDenied'])
    expect(said.leftTwice).toBe(de['failure.leftTwice'])
    expect(said['notEnoughSpace.right']).toBeUndefined()
  })
})
