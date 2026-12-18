// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import type { FolderListing } from '../lib/api'
import { HostContext, type Host } from '../lib/host'
import { en, type Translate } from '../lib/i18n.data'
import { NoAnswer } from '../lib/outOfReach'
import { learnTargets } from '../lib/targetLabels'
import { FolderPicker, placeOffers, type Known } from './FolderPicker'

afterEach(cleanup)

/** A host whose listings arrive only when the test lets them. */
function slowHost() {
  const waiting = new Map<string, (listing: FolderListing) => void>()
  const host: Host = {
    browse: (path = '') => new Promise((resolve) => waiting.set(path, resolve)),
    makeDir: (at: string, name: string) => Promise.resolve({ path: `${at}/${name}` }),
    excludeSets: () => Promise.resolve([]),
  }
  const answer = async (path: string, names: string[]) => {
    waiting.get(path)!({
      path,
      parent: '',
      entries: names.map((name) => ({ name, path: `${path}/${name}` })),
    } as FolderListing)
    await waitFor(() => expect(screen.queryByText('Listing the folders…')).toBeNull())
  }
  return { host, answer }
}

/** The path the picker shows as chosen, as one line. */
const chosen = () => screen.getByText('Chosen').nextElementSibling?.textContent

function open(host: Host, start = 'nas:photos', known: Known[] = []) {
  render(
    <HostContext.Provider value={host}>
      <FolderPicker open start={start} known={known} onPick={() => {}} onClose={() => {}} />
    </HostContext.Provider>,
  )
}

const t: Translate = (key, vars) =>
  Object.entries(vars ?? {}).reduce<string>((s, [k, v]) => s.replace(`{${k}}`, String(v)), en[key])

/** A host where every target is switched off and this machine lists one folder. */
function offHost(refusal: unknown = new NoAnswer()) {
  const asked: string[] = []
  const host: Host = {
    browse: (path = '') => {
      asked.push(path)
      if (path.includes(':')) return Promise.reject(refusal)
      return Promise.resolve({ path, parent: '', entries: [{ name: 'home', path: '/home' }] } as FolderListing)
    },
    excludeSets: () => Promise.resolve([]),
  }
  return { host, asked }
}

describe('the folder picker', () => {
  it('says it is listing while a folder on a target has not answered', async () => {
    const { host, answer } = slowHost()
    open(host)
    expect(screen.getByText('Listing the folders…')).toBeTruthy()
    await answer('nas:photos', ['2025', '2026'])
    expect(screen.queryByText('Listing the folders…')).toBeNull()
  })

  it('hides the folder it leaves while the next one is listed', async () => {
    const { host, answer } = slowHost()
    open(host)
    await answer('nas:photos', ['2025', '2026'])
    fireEvent.click(screen.getByText('2026'))
    expect(screen.getByText('Listing the folders…')).toBeTruthy()
    expect(screen.queryByText('2025')).toBeNull()
  })

  it('says a folder without subfolders is empty once it has answered', async () => {
    const { host, answer } = slowHost()
    open(host)
    await answer('nas:photos', ['2026'])
    fireEvent.click(screen.getByText('2026'))
    await answer('nas:photos/2026', [])
    expect(screen.getByText('No folders in here.')).toBeTruthy()
    expect(screen.queryByText('Listing the folders…')).toBeNull()
  })

  it('names the target it opens before the target answers', () => {
    const { host } = slowHost()
    open(host)
    expect(chosen()).toBe('nas: photos')
    expect(screen.queryByText('Drives and roots')).toBeNull()
  })

  it('names the folder it opens while that folder is listed', async () => {
    const { host, answer } = slowHost()
    open(host)
    await answer('nas:photos', ['2026'])
    fireEvent.click(screen.getByText('2026'))
    expect(chosen()).toBe('nas: photos/2026')
  })

  it('opens a folder on the way to the chosen one from its name', async () => {
    const { host, answer } = slowHost()
    open(host)
    await answer('nas:photos', ['2026'])
    fireEvent.click(screen.getByText('2026'))
    await answer('nas:photos/2026', [])
    fireEvent.click(screen.getByRole('button', { name: 'photos' }))
    expect(chosen()).toBe('nas: photos')
  })

  it('offers the folder buttons only once the folder being opened has answered', async () => {
    const { host, answer } = slowHost()
    open(host)
    await answer('nas:photos', ['2026'])
    fireEvent.click(screen.getByText('2026'))
    const choose = () => screen.getByRole('button', { name: 'Use this folder' }) as HTMLButtonElement
    const make = () => screen.queryByRole('button', { name: 'New folder' })
    expect(choose().disabled).toBe(true)
    expect(make()).toBeNull()
    await answer('nas:photos/2026', [])
    expect(choose().disabled).toBe(false)
    expect(make()).not.toBeNull()
  })

  it('lists hidden folders once the switch is on and remembers the switch', async () => {
    localStorage.clear()
    const asked: { path: string; hidden: boolean }[] = []
    const host: Host = {
      browse: (path = '', hidden = false) => {
        asked.push({ path, hidden })
        const names = hidden ? ['.backup', 'Music'] : ['Music']
        return Promise.resolve({
          path,
          parent: '',
          entries: names.map((name) => ({ name, path: `${path}/${name}` })),
        } as FolderListing)
      },
      excludeSets: () => Promise.resolve([]),
    }
    open(host)
    await screen.findByText('Music')
    expect(screen.queryByText('.backup')).toBeNull()
    const hidden = () => screen.getByRole('switch', { name: 'Show hidden folders' })
    expect(hidden().getAttribute('aria-checked')).toBe('false')

    fireEvent.click(hidden())
    await screen.findByText('.backup')
    expect(asked.at(-1)).toEqual({ path: 'nas:photos', hidden: true })

    cleanup()
    asked.length = 0
    open(host)
    await screen.findByText('.backup')
    expect(hidden().getAttribute('aria-checked')).toBe('true')
    expect(asked).toEqual([{ path: 'nas:photos', hidden: true }])
    localStorage.clear()
  })
})

describe('the places in the folder picker', () => {
  afterEach(() => learnTargets([]))

  const known = placeOffers(
    [{ path: 'volume:usb', label: 'USB stick', attached: true }],
    [
      { name: 'nas', label: 'Home NAS', type: 'sftp', mark: 'IconServer' },
      { name: 'drive', label: 'Google Drive', type: 'drive', mark: 'IconGoogleDrive' },
      { name: 'laptop', label: 'Laptop photos', type: 'arrowloop-peer', provider: 'peer', mark: 'IconLaptop' },
    ],
    t,
  )

  it('stand as tiles with their logos at the top', async () => {
    const { host } = offHost()
    open(host, '', known)
    const tiles = await screen.findByRole('list', { name: 'Drives and roots' })
    const names = [...tiles.querySelectorAll('li')].map((li) => li.textContent)
    expect(names).toEqual([
      expect.stringContaining('USB stick'),
      expect.stringContaining('Home NAS'),
      expect.stringContaining('Google Drive'),
      expect.stringContaining('Laptop photos'),
    ])
    expect(tiles.querySelectorAll('svg').length).toBeGreaterThanOrEqual(4)
  })

  it('name a paired device as the source of its shared folder', () => {
    expect(known.find((k) => k.value === 'laptop:')?.sub).toBe('Paired device')
  })

  it('stay on offer inside a folder, so another place is one press away', async () => {
    const { host } = offHost()
    open(host, '/home', known)
    await screen.findByText('home')
    expect(screen.getByRole('list', { name: 'Drives and roots' })).toBeTruthy()
  })
})

describe('the folder picker on a target that does not answer', () => {
  afterEach(() => learnTargets([]))

  it('names the target and keeps the other places on offer', async () => {
    learnTargets([{ name: 'nas', label: 'Home NAS' }])
    const { host, asked } = offHost()
    open(host, 'nas:photos', placeOffers([], [{ name: 'nas', label: 'Home NAS', type: 'sftp' }], t))
    expect(await screen.findByText(/Home NAS didn't answer/)).toBeTruthy()
    expect(screen.queryByText('Listing the folders…')).toBeNull()
    expect(screen.getByRole('list', { name: 'Drives and roots' })).toBeTruthy()
    // The silence is said rather than hidden behind a jump to the top.
    expect(asked).toEqual(['nas:photos', ''])
  })

  it('says so when the engine reports the target out of reach', async () => {
    const { host } = offHost({ message: 'cannot read nas:', failure: { code: 'unreachable' } })
    open(host, 'nas:')
    expect(await screen.findByText(/nas didn't answer/)).toBeTruthy()
  })

  it('asks the target again on Try again', async () => {
    const { host, asked } = offHost()
    open(host, 'nas:photos')
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(asked.filter((p) => p === 'nas:photos')).toHaveLength(2))
  })

  it('turns a ring while the target is being asked', () => {
    const { host } = slowHost()
    open(host)
    expect(document.querySelector('[data-glim="BusyRing"]')).toBeTruthy()
  })
})

describe('the folder picker on a target without a password or a key', () => {
  afterEach(() => learnTargets([]))

  it("says what the target needs instead of the engine's words", async () => {
    learnTargets([{ name: 'eb7ff8a8837b', label: 'deadnas' }])
    const { host } = offHost({
      message: "cannot read deadnas: couldn't connect to ssh-agent: SSH agent requested but SSH_AUTH_SOCK not-specified",
      failure: { code: 'noCredentials' },
    })
    open(host, '', placeOffers([], [{ name: 'eb7ff8a8837b', label: 'deadnas', type: 'sftp' }], t))
    fireEvent.click(await screen.findByRole('button', { name: /deadnas/ }))
    expect(await screen.findByText(t('pick.noCredentials', { target: 'deadnas' }))).toBeTruthy()
    expect(screen.queryByText(/ssh-agent/)).toBeNull()
  })
})

describe('the folder picker on a renamed target', () => {
  afterEach(() => learnTargets([]))

  it("heads the folder with the target's name, not its id", async () => {
    learnTargets([{ name: 'nas', label: 'Home Lab - Keller' }])
    const { host, answer } = slowHost()
    open(host)
    expect(chosen()).toBe('Home Lab - Keller: photos')
    await answer('nas:photos', ['2026'])
    expect(chosen()).toBe('Home Lab - Keller: photos')
    expect(screen.queryByText('nas:photos')).toBeNull()
  })
})
