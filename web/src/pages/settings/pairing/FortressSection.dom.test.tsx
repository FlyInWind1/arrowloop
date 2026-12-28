// @vitest-environment jsdom
// The fortress on the Pairing tile: outside one, the twelve words join it;
// inside, the Fortress card on top shows the phrase behind a fresh sign-in
// with its QR code, changes it and lets ArrowLoop step out and back in, or
// leave one it joined with its own words, and every permission saves as it is
// switched. Where the last sign-in is a while ago,
// the password question stands in for a new one.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { fortressText } from '@glimstone/core'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { FortressInfo, FortressPermission } from '../../../lib/fortress'

const PHRASE = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const NEW_PHRASE = 'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong'

const calls: string[] = []
const toasts: string[] = []
let joinRefusal: Error | null = null
let openRefusal: Error | null = null
let stepOutRefusal: Error | null = null
let passwordSet = true
// Whether the last sign-in is recent enough for the phrase, and whether the
// kit may ask for the password instead of a new one.
let fresh = false
let askPassword = true
let left = [{ app: '', device: 'Cellar' }]

vi.mock('../../../lib/api', async (original) => {
  const actual = await original<typeof import('../../../lib/api')>()
  const again = () => Promise.reject(Object.assign(new actual.ApiError('signInAgain', 403, 'signInAgain'), { askPassword }))
  const stale = () => passwordSet && !fresh
  return {
    ...actual,
    api: {
      joinFortress: (phrase: string) => {
        calls.push(`join ${phrase}`)
        return joinRefusal ? Promise.reject(joinRefusal) : Promise.resolve(joined())
      },
      showFortressPhrase: () => (stale() ? again() : Promise.resolve({ phrase: PHRASE, code: PHRASE })),
      changeFortressPhrase: () => {
        calls.push('change')
        return stale() ? again() : Promise.resolve({ phrase: NEW_PHRASE, code: NEW_PHRASE, left })
      },
      setFortressPermission: (p: FortressPermission) => {
        calls.push(`permission ${p.from} ${p.to} ${p.action} ${p.on}`)
        return Promise.resolve(joined({ permissions: [p] }))
      },
      removeFortressMember: (id: string) => {
        calls.push(`remove ${id}`)
        return Promise.resolve(joined({ removed: [{ app: 'firesquire', name: 'FireSquire', device: 'Tower' }] }))
      },
      leaveFortress: () => {
        calls.push('leave')
        return Promise.resolve(outside())
      },
      stepOutOfFortress: () => {
        calls.push('step out')
        return stepOutRefusal ? Promise.reject(stepOutRefusal) : Promise.resolve(outside({ steppedOut: true }))
      },
      rejoinFortress: () => {
        calls.push('rejoin')
        return Promise.resolve(joined({ phrase: false }))
      },
      openFortressMember: (id: string) => {
        calls.push(`open ${id}`)
        return openRefusal ? Promise.reject(openRefusal) : Promise.resolve({ path: `/fortress/open/ticket-of-${id}` })
      },
      fortressMemberStatus: (id: string, lang: string) => {
        calls.push(`status ${id} ${lang}`)
        return Promise.resolve({
          report: { state: 'ok', needsYou: [{ severity: 'warn', text: 'Two updates wait' }], work: [], next: [] },
          log: [{ at: '2026-11-12T18:00:00Z', level: 'info', text: 'Checked the containers' }],
        })
      },
    },
  }
})

vi.mock('../../../lib/toast', () => ({ useToast: () => (message: string) => toasts.push(message) }))

import { SignInReauthWindow } from '@glimstone/react/SignInReauthWindow'

import { ApiError, whenSignedOut } from '../../../lib/api'
import { en, useT } from '../../../lib/i18n'
import { reauthClient } from '../../../lib/signIn'
import { reauthText } from '../../../lib/signInWords'
import { FortressSection, PhraseRow } from './FortressSection'

function outside(over: Partial<FortressInfo> = {}): FortressInfo {
  return {
    joined: false,
    phrase: false,
    device: 'Tower',
    defaultDevice: 'Tower',
    passwordSet,
    members: [],
    permissions: [],
    removed: [],
    removedHere: false,
    phraseChanged: false,
    steppedOut: false,
    ...over,
  }
}
const joined = (over: Partial<FortressInfo> = {}) => outside({ joined: true, phrase: true, ...over })

const refreshed = vi.fn()

function Page({ start, pairedWith = [] }: { start: FortressInfo; pairedWith?: string[] }) {
  const { t } = useT()
  const [fortress, setFortress] = useState(start)
  return (
    <>
      {fortress.joined && (
        <div data-testid="phrase-card">
          <PhraseRow fortress={fortress} pairedWith={pairedWith} onRefresh={refreshed} />
        </div>
      )}
      <FortressSection fortress={fortress} pairedWith={pairedWith} hueStart={7} onFortress={setFortress} onRefresh={refreshed} />
      <SignInReauthWindow api={reauthClient} text={reauthText(t)} />
    </>
  )
}

/** Answers the password question in its window. */
async function confirmPassword(password: string) {
  const window = await screen.findByRole('dialog', { name: 'Your password, please' })
  fireEvent.change(within(window).getByLabelText('Password'), { target: { value: password } })
  await act(async () => fireEvent.click(document.querySelector('[data-signin-reauth="confirm"]')!))
}

const button = (hook: string) => document.querySelector<HTMLButtonElement>(`[data-fortress="${hook}"]`)!

/** The join window draws its word fields a moment after it opens. */
async function openJoin() {
  fireEvent.click(await screen.findByRole('button', { name: 'Join a fortress' }))
  return waitFor(() => {
    const field = document.querySelector<HTMLInputElement>('[data-word="0"]')
    expect(field).toBeTruthy()
    return field!
  })
}

beforeEach(() => {
  localStorage.clear()
  calls.length = 0
  toasts.length = 0
  joinRefusal = null
  openRefusal = null
  stepOutRefusal = null
  passwordSet = true
  fresh = false
  askPassword = true
  left = [{ app: '', device: 'Cellar' }]
  refreshed.mockReset()
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    calls.push(url.replace(/^.*\/api\/signin\/v1\//, 'kit '))
    const right = url.endsWith('me/confirm') && JSON.parse(String(init.body)).password === 'hunter2'
    if (right) fresh = true
    return new Response(JSON.stringify(right || url.endsWith('logout') ? {} : { error: 'wrongPassword' }), {
      status: right || url.endsWith('logout') ? 200 : 401,
      headers: { 'Content-Type': 'application/json' },
    })
  })
})
afterEach(() => {
  // A question left open would still wait in the next test.
  reauthClient.reauth.cancel()
  cleanup()
  vi.unstubAllGlobals()
})

describe('the fortress on the Pairing tile', () => {
  it('joins with the twelve words pasted into the first field', async () => {
    render(<Page start={outside()} />)
    expect(await screen.findByText('Not in a fortress yet')).toBeTruthy()
    fireEvent.change(await openJoin(), { target: { value: PHRASE } })
    expect(document.querySelectorAll<HTMLInputElement>('[data-word]')[11].value).toBe('about')
    await act(async () => fireEvent.click(button('join')))
    expect(calls).toEqual([`join ${PHRASE}`])
    expect(await screen.findByText('ArrowLoop is in the fortress now')).toBeTruthy()
    expect(refreshed).toHaveBeenCalled()
  })

  it('is an empty card titled Fortress that names the state inside it while ArrowLoop is in none', async () => {
    render(<Page start={outside()} />)
    const card = (await screen.findByText('Not in a fortress yet')).closest<HTMLElement>('.glim-panel')!
    expect(card.getAttribute('data-glim-title')).toBe(en['fortress.title'])
    expect(card.querySelector('.glim-empty-foot')?.textContent).toBe('Join a fortress')
  })

  it('names a mistyped word and keeps the window open', async () => {
    joinRefusal = new ApiError('unknown word', 400, 'unknown_word', { word: 'recieve', position: '7', count: '12' })
    render(<Page start={outside()} />)
    fireEvent.change(await openJoin(), { target: { value: PHRASE } })
    await act(async () => fireEvent.click(button('join')))
    expect((await screen.findByRole('alert')).textContent).toBe(en['pairing.errUnknownWord'].replace('{position}', '7').replace('{word}', 'recieve'))
  })

  it('says so when ArrowLoop is in a fortress already', async () => {
    joinRefusal = new ApiError('this instance is in a fortress already', 409, 'inFortress')
    render(<Page start={outside()} />)
    fireEvent.change(await openJoin(), { target: { value: PHRASE } })
    await act(async () => fireEvent.click(button('join')))
    expect((await screen.findByRole('alert')).textContent).toBe(en['fortress.inFortress'])
  })

  it('says the fortress takes no new app while a removal waits for a new phrase', async () => {
    joinRefusal = new ApiError('Conflict', 409, 'closedUntilNewPhrase')
    render(<Page start={outside()} />)
    fireEvent.change(await openJoin(), { target: { value: PHRASE } })
    await act(async () => fireEvent.click(button('join')))
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The fortress takes no new apps right now because a member was removed. You need the new phrase to get in.',
    )
  })

  it('says where the phrase comes from in words that fit this page', async () => {
    render(<Page start={outside()} />)
    expect(await screen.findByRole('img', { name: en['fortress.outBody'].replace('{app}', 'ArrowLoop') })).toBeTruthy()
    await openJoin()
    expect(screen.getByText(en['fortress.phraseWhere'])).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/under Instances|instances of ArrowLoop show up here/)
  })

  it('says that the pairing with the other instances comes along', async () => {
    render(<Page start={outside()} pairedWith={['attic']} />)
    await openJoin()
    expect(screen.getByText('ArrowLoop is already paired with attic. Joining moves that pairing into the fortress, so there is nothing to pair again.')).toBeTruthy()
  })

  it('keeps the phrase and its change on the phrase card, and leaving and the switch in the Fortress card', async () => {
    render(<Page start={joined()} />)
    const phrase = await screen.findByTestId('phrase-card')
    await waitFor(() => expect(phrase.contains(button('show'))).toBe(true))
    expect(phrase.contains(button('open-change'))).toBe(true)
    expect(document.querySelectorAll('[data-fortress="show"]')).toHaveLength(1)
    const card = document.querySelector('[data-glim="FortressPairing"]')!
    const rows = card.querySelectorAll('.glim-field-row')
    expect(rows).toHaveLength(2)
    expect(rows[0].contains(button('open-leave'))).toBe(true)
    expect(rows[1].contains(button('others'))).toBe(true)
    expect(document.querySelector('.glim-fortress-switch')).toBeNull()
  })

  it('draws no phrase row where ArrowLoop keeps no phrase', async () => {
    render(<Page start={joined({ phrase: false })} />)
    await screen.findByText(en['fortress.title'])
    expect(button('show')).toBeNull()
    expect(button('open-change')).toBeNull()
  })

  it('shows the phrase with its QR code only after the password', async () => {
    render(<Page start={joined()} />)
    await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Show phrase' })))
    await confirmPassword('wrong')
    expect(await screen.findByText('That password is not right.')).toBeTruthy()
    expect(document.querySelector('[data-fortress="words"]')).toBeNull()
    await confirmPassword('hunter2')
    await waitFor(() => expect(button('words').querySelectorAll('li')).toHaveLength(12))
    expect(document.querySelector('[data-fortress="qr"]')).toBeTruthy()
    expect(screen.queryByLabelText('Password of ArrowLoop')).toBeNull()
  })

  it('shows the phrase at once after a recent sign-in', async () => {
    fresh = true
    render(<Page start={joined()} />)
    await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Show phrase' })))
    await waitFor(() => expect(button('words').querySelectorAll('li')).toHaveLength(12))
    expect(screen.queryByRole('dialog', { name: 'Your password, please' })).toBeNull()
  })

  it('sends the person to sign in again where the password may not stand in', async () => {
    askPassword = false
    const out = vi.fn()
    const stop = whenSignedOut(out)
    render(<Page start={joined()} />)
    await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Show phrase' })))
    await waitFor(() => expect(out).toHaveBeenCalledWith('again'))
    stop()
    expect(calls).toContain('kit logout')
    expect(screen.queryByRole('dialog', { name: 'Your password, please' })).toBeNull()
  })

  it('asks for the password before the phrase changes, and a wrong one changes nothing', async () => {
    render(<Page start={joined()} />)
    fireEvent.click(await waitFor(() => button('open-change')))
    await act(async () => fireEvent.click(button('change')))
    expect(calls).toEqual(['change'])
    await confirmPassword('wrong')
    expect(calls).toEqual(['change', 'kit me/confirm'])
    expect(await screen.findByText('That password is not right.')).toBeTruthy()
    expect(document.querySelector('[data-fortress="words"]')).toBeNull()
  })

  it('keeps the phrase without a word when the password window closes', async () => {
    render(<Page start={joined()} />)
    fireEvent.click(await waitFor(() => button('open-change')))
    await act(async () => fireEvent.click(button('change')))
    await screen.findByRole('dialog', { name: 'Your password, please' })
    const window = screen.getByRole('dialog', { name: 'Your password, please' })
    await act(async () => fireEvent.click(within(window).getByRole('button', { name: 'Cancel' })))
    expect(calls).toEqual(['change'])
    await waitFor(() => expect(button('change').disabled).toBe(false))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('stays silent when the password window closes instead of showing the phrase', async () => {
    render(<Page start={joined()} />)
    await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Show phrase' })))
    const window = await screen.findByRole('dialog', { name: 'Your password, please' })
    await act(async () => fireEvent.click(within(window).getByRole('button', { name: 'Cancel' })))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(toasts).toEqual([])
  })

  it('changes the phrase without asking where ArrowLoop has no password', async () => {
    passwordSet = false
    render(<Page start={joined()} />)
    fireEvent.click(await waitFor(() => button('open-change')))
    await act(async () => fireEvent.click(button('change')))
    expect(calls).toEqual(['change'])
    expect(button('words').textContent).toContain('wrong')
  })

  it('changes the phrase for the password and leaves from the Fortress card', async () => {
    render(<Page start={joined()} />)
    expect(await screen.findByText(en['fortress.title'])).toBeTruthy()
    fireEvent.click(button('open-change'))
    expect(screen.getByText(en['fortress.changeAway'])).toBeTruthy()
    await act(async () => fireEvent.click(button('change')))
    await confirmPassword('hunter2')
    expect(calls).toEqual(['change', 'kit me/confirm', 'change'])
    await waitFor(() => expect(button('words').textContent).toContain('wrong'))
    expect(screen.getByText(en['fortress.changedLeft'].replace('{devices}', 'Cellar'))).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    fireEvent.click(button('open-leave'))
    await act(async () => fireEvent.click(button('leave')))
    expect(calls).toEqual(['change', 'kit me/confirm', 'change', 'leave'])
    expect(await screen.findByText('Not in a fortress yet')).toBeTruthy()
    expect(refreshed).toHaveBeenCalled()
  })

  it('names the app beside every device still on the old phrase, once per member', async () => {
    passwordSet = false
    left = [
      { app: 'BombVault', device: 'Tower' },
      { app: 'FireSquire', device: 'Tower' },
    ]
    render(<Page start={joined()} />)
    fireEvent.click(await waitFor(() => button('open-change')))
    await act(async () => fireEvent.click(button('change')))
    expect(screen.getByText(en['fortress.changedLeft'].replace('{devices}', 'BombVault on Tower and FireSquire on Tower'))).toBeTruthy()
  })

  it('says on the Fortress card that the fortress has a new phrase and takes the new words', async () => {
    render(<Page start={joined({ phraseChanged: true })} />)
    const glim = fortressText('en')
    const note = await waitFor(() => {
      const found = document.querySelector('[data-glim="FortressPairing"] [data-fortress="moved"]')
      expect(found).toBeTruthy()
      return found!
    })
    expect(note.textContent).toContain(glim.changedTitle)
    expect(note.textContent).toContain(glim.phraseMoved.replace('{app}', 'ArrowLoop'))
    fireEvent.click(button('open-new-words'))
    const field = await waitFor(() => {
      const found = document.querySelector<HTMLInputElement>('[data-word="0"]')
      expect(found).toBeTruthy()
      return found!
    })
    fireEvent.change(field, { target: { value: NEW_PHRASE } })
    await act(async () => fireEvent.click(button('join')))
    expect(calls).toEqual([`join ${NEW_PHRASE}`])
    await waitFor(() => expect(document.querySelector('[data-fortress="moved"]')).toBeNull())
  })

  it('says nothing about a new phrase while the fortress has none', async () => {
    render(<Page start={joined()} />)
    await screen.findByText(en['fortress.title'])
    expect(document.querySelector('[data-fortress="moved"]')).toBeNull()
    expect(document.querySelector('[data-fortress="open-new-words"]')).toBeNull()
  })

  it('saves a permission the moment its switch flips', async () => {
    const start = joined({
      members: [{ id: 'b1', app: 'bombvault', name: 'BombVault', version: '9.1.0', device: 'Tower', deployment: 'container', kind: 'instance', online: true, relay: false, pages: true }],
      permissions: [{ from: 'bombvault', to: 'arrowloop', action: 'backup.export', on: true }],
    })
    render(<Page start={start} />)
    fireEvent.click(await waitFor(() => button('others')))
    const permission = await screen.findByRole('switch', { name: en['fortress.action.backupExport'] })
    await act(async () => fireEvent.click(permission))
    expect(calls).toEqual(['permission bombvault arrowloop backup.export false'])
    expect(toasts).toEqual([`Switched off: ${en['fortress.action.backupExport']}`])
  })

  it('shows the logos of both apps beside a permission', async () => {
    const logo = 'data:image/svg+xml;base64,PHN2Zy8+'
    const start = joined({
      members: [{ id: 'b1', app: 'bombvault', name: 'BombVault', version: '9.1.0', device: 'Tower', deployment: 'container', kind: 'instance', online: true, relay: false, pages: true, logo }],
      permissions: [{ from: 'bombvault', to: 'arrowloop', action: 'backup.export', on: true }],
    })
    render(<Page start={start} />)
    fireEvent.click(await waitFor(() => button('others')))
    await screen.findByRole('switch', { name: en['fortress.action.backupExport'] })
    const [from, to] = [...document.querySelectorAll('[data-permission] img')].map((img) => img.getAttribute('src'))
    expect(from).toBe(logo)
    expect(to).toMatch(/^data:image\/svg\+xml,/)
  })

  it('lists the permissions without a filter while every one of them involves ArrowLoop', async () => {
    const start = joined({
      members: [{ id: 'b1', app: 'bombvault', name: 'BombVault', version: '9.1.0', device: 'Tower', deployment: 'container', kind: 'instance', online: true, relay: false, pages: true }],
      permissions: [
        { from: 'bombvault', to: 'arrowloop', action: 'backup.export', on: true },
        { from: 'bombvault', to: 'arrowloop', action: 'backup.import', on: false },
      ],
    })
    render(<Page start={start} />)
    fireEvent.click(await waitFor(() => button('others')))
    await screen.findByRole('switch', { name: en['fortress.action.backupExport'] })
    expect(screen.queryByRole('radiogroup', { name: 'Permissions' })).toBeNull()
    expect(document.querySelectorAll('[data-permission]')).toHaveLength(2)
  })

  it('names the app that has to switch on an import, and still switches one off', async () => {
    const vault = { id: 'b1', app: 'bombvault', name: 'BombVault', version: '10.10.0', device: 'Tower', deployment: 'container', kind: 'instance', online: true, relay: false, pages: true }
    const knight = { ...vault, id: 'k1', app: 'knightloader', name: 'KnightLoader', version: '3.2.6' }
    const start = joined({
      members: [vault, knight],
      permissions: [
        { from: 'bombvault', to: 'knightloader', action: 'backup.import', on: false },
        { from: 'knightloader', to: 'bombvault', action: 'backup.import', on: true },
        { from: 'bombvault', to: 'arrowloop', action: 'backup.import', on: false },
      ],
    })
    render(<Page start={start} />)
    fireEvent.click(await waitFor(() => button('others')))
    expect(await screen.findByText('You can only switch this on in KnightLoader.')).toBeTruthy()
    expect(screen.getAllByRole('switch', { name: en['fortress.action.backupImport'] })).toHaveLength(2)
  })

  describe('Open on another app', () => {
    const vault = { id: 'b1', app: 'bombvault', name: 'BombVault', version: '9.1.0', device: 'Tower', deployment: 'container', kind: 'instance', online: true, relay: false, pages: true }
    const roll = { ...vault, id: 't1', app: 'tollroll', name: 'TollRoll', deployment: 'plugin', pages: false }

    async function openOn(app: string) {
      fireEvent.click(await waitFor(() => button('others')))
      const card = await waitFor(() => document.querySelector(`[data-fortress-app="${app}"]`)!)
      await act(async () => fireEvent.click(card.querySelector<HTMLButtonElement>('[data-fortress="open"]')!))
    }

    it('opens the pages of an app that has them in a tab of their own', async () => {
      const opened = vi.spyOn(window, 'open').mockReturnValue(null)
      render(<Page start={joined({ members: [vault] })} />)
      await openOn('bombvault')
      expect(calls).toEqual(['open b1'])
      expect(opened).toHaveBeenCalledWith('/fortress/open/ticket-of-b1', '_blank', 'noopener')
      opened.mockRestore()
    })

    it('says why an app did not open', async () => {
      openRefusal = new ApiError('no password there', 403, 'ui_no_login')
      const opened = vi.spyOn(window, 'open').mockReturnValue(null)
      render(<Page start={joined({ members: [vault] })} />)
      await openOn('bombvault')
      expect(opened).not.toHaveBeenCalled()
      expect(toasts).toEqual(['This app needs an update before you can open it from here.'])
      opened.mockRestore()
    })

    it('opens another app without a password here too', async () => {
      passwordSet = false
      const opened = vi.spyOn(window, 'open').mockReturnValue(null)
      render(<Page start={joined({ members: [vault] })} />)
      await openOn('bombvault')
      expect(calls).toEqual(['open b1'])
      expect(opened).toHaveBeenCalledWith('/fortress/open/ticket-of-b1', '_blank', 'noopener')
      expect(toasts).toEqual([])
      opened.mockRestore()
    })

    it('shows how an app without pages is doing', async () => {
      render(<Page start={joined({ members: [roll] })} />)
      await openOn('tollroll')
      expect(calls).toEqual(['status t1 en'])
      expect(await screen.findByText('Two updates wait')).toBeTruthy()
      expect(screen.getByText('Checked the containers')).toBeTruthy()
    })
  })

  describe('Remove on another app', () => {
    const squire = { id: 'fs1', app: 'firesquire', name: 'FireSquire', version: '1.3.1', device: 'Tower', deployment: 'plugin', kind: 'instance', online: true, relay: false, pages: false }

    it('asks first, then offers the new phrase behind a fresh sign-in', async () => {
      render(<Page start={joined({ members: [squire] })} />)
      fireEvent.click(await waitFor(() => button('others')))
      const card = await waitFor(() => document.querySelector('[data-fortress-app="firesquire"]')!)
      fireEvent.click(within(card as HTMLElement).getByRole('button', { name: 'Remove' }))
      expect(screen.getByRole('dialog', { name: 'Remove FireSquire on Tower?' })).toBeTruthy()
      expect(calls).toEqual([])
      await act(async () => fireEvent.click(button('remove')))
      expect(calls).toEqual(['remove fs1'])
      expect(screen.getByRole('dialog', { name: 'Change the phrase now?' })).toBeTruthy()
      await act(async () => fireEvent.click(button('change')))
      await confirmPassword('hunter2')
      expect(calls).toEqual(['remove fs1', 'change', 'kit me/confirm', 'change'])
      await waitFor(() => expect(button('words').textContent).toContain('wrong'))
      expect(refreshed).toHaveBeenCalled()
    })

    it('names who was removed until the phrase changes', async () => {
      render(<Page start={joined({ removed: [{ app: 'firesquire', name: 'FireSquire', device: 'Tower' }] })} />)
      const line = await waitFor(() => button('removed'))
      expect(line.textContent).toContain('Removed: FireSquire on Tower. No new app can join until you change the phrase.')
      expect(within(line).getByRole('button', { name: 'Change phrase' })).toBeTruthy()
    })

    it('says so when another app took ArrowLoop out', async () => {
      render(<Page start={outside({ removedHere: true })} />)
      expect(await screen.findByText('Removed from the fortress')).toBeTruthy()
      expect(screen.getByRole('img', { name: 'Another app in the fortress removed ArrowLoop. Once the phrase has changed, the new one gets you back in.' })).toBeTruthy()
    })
  })
  describe('in the fortress pairing put ArrowLoop in', () => {
    const glim = fortressText('en')
    const paired = () => joined({ phrase: false })
    const row = () => button('stepOut')?.closest('.glim-field-row') ?? button('rejoin')?.closest('.glim-field-row')

    it('says In on the Your fortress row and offers Leave fortress there', async () => {
      render(<Page start={paired()} />)
      await waitFor(() => expect(button('stepOut')).toBeTruthy())
      expect(row()!.textContent).toContain(glim.yourFortress)
      expect(row()!.textContent).toContain(glim.inFortress)
      expect(button('stepOut').textContent).toContain(glim.leave)
      expect(button('open-leave')).toBeNull()
    })

    it('steps out only on the second press of Leave fortress and asks no phrase to come back', async () => {
      render(<Page start={paired()} />)
      fireEvent.click(await waitFor(() => button('stepOut')))
      expect(button('stepOut').textContent).toContain(glim.stepOutAsk)
      expect(calls).toEqual([])
      await act(async () => fireEvent.click(button('stepOut')))
      expect(calls).toEqual(['step out'])
      await waitFor(() => expect(row()!.textContent).toContain(glim.steppedOut))
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(refreshed).toHaveBeenCalled()
    })

    it('rejoins with one press and no words to type', async () => {
      render(<Page start={outside({ steppedOut: true })} />)
      const rejoin = await waitFor(() => document.querySelector<HTMLButtonElement>('[data-glim="FortressPairing"] [data-fortress="rejoin"]')!)
      expect(rejoin.textContent).toContain(glim.rejoin)
      await act(async () => fireEvent.click(rejoin))
      expect(calls).toEqual(['rejoin'])
      await waitFor(() => expect(row()!.textContent).toContain(glim.inFortress))
      expect(document.querySelector('[data-word]')).toBeNull()
    })

    it('says on the Fortress card that ArrowLoop stepped out and rejoins from there too', async () => {
      render(<Page start={outside({ steppedOut: true })} />)
      expect(await screen.findByText(glim.steppedOutTitle)).toBeTruthy()
      expect(screen.queryByText('Not in a fortress yet')).toBeNull()
      const card = document.querySelector('[data-glim="Fortress"]')!
      await act(async () => fireEvent.click(card.querySelector<HTMLButtonElement>('[data-fortress="rejoin"]')!))
      expect(calls).toEqual(['rejoin'])
    })

    it('says why it could not step out and stays in', async () => {
      stepOutRefusal = new ApiError('busy', 409, 'phraseExists')
      render(<Page start={paired()} />)
      fireEvent.click(await waitFor(() => button('stepOut')))
      await act(async () => fireEvent.click(button('stepOut')))
      expect((await screen.findByRole('alert')).textContent).toBe(en['pairing.errExists'])
      expect(row()!.textContent).toContain(glim.inFortress)
    })

    it('keeps Leave fortress behind its window on a fortress joined with its own words', async () => {
      render(<Page start={joined()} />)
      await waitFor(() => expect(button('open-leave')).toBeTruthy())
      expect(button('stepOut')).toBeNull()
      fireEvent.click(button('open-leave'))
      await act(async () => fireEvent.click(button('leave')))
      expect(calls).toEqual(['leave'])
    })
  })
})
