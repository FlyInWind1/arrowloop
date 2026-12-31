// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, type DeskUpdate, type Settings, type WindowSettings } from '../../lib/api'
import { GLIMSTONE_VERSION } from '../../lib/glimstone/version'
import { CHANGES } from '../../lib/whatsNew'

const updateCheck = vi.fn()
const diagnostics = vi.fn(() => Promise.resolve(new Blob(['PK'], { type: 'application/zip' })))
const versions = vi.fn(() =>
  Promise.resolve<{
    arrowloop: string
    rclone: string
    age?: string
    adiantum?: string
    parleyport?: string
    yggdrasil?: string
    go: string
    deployment?: string
    newRelease?: string
    checkedAt?: string
    installer?: string
  }>({
    arrowloop: 'v1.8.0',
    rclone: 'v1.75.2',
    age: 'v1.4.0',
    adiantum: 'v1.1.1',
    parleyport: 'v1.4.1',
    yggdrasil: 'v0.5.15',
    go: 'go1.27.1',
  }),
)
const windowUpdate = vi.fn(() => Promise.resolve<DeskUpdate>({ busy: false, percent: -1 }))
const startUpdate = vi.fn(() => Promise.resolve<DeskUpdate>({ busy: true, percent: 0 }))
const restart = vi.fn(() => Promise.resolve({ restarting: true }))
const saveSettings = vi.fn((s: Settings) => Promise.resolve(s))
const pushed: { message: string; severity?: string }[] = []

vi.mock('../../lib/api', async (actual) => ({
  ...(await actual<typeof import('../../lib/api')>()),
  api: {
    versions: () => versions(),
    updateCheck: () => updateCheck(),
    diagnostics: () => diagnostics(),
    settings: () => Promise.resolve({}),
    saveSettings: (s: Settings) => saveSettings(s),
    windowUpdate: () => windowUpdate(),
    startUpdate: () => startUpdate(),
    restart: () => restart(),
  },
}))
vi.mock('../../lib/toast', () => ({
  useToast: () => (message: string, severity?: string) => pushed.push({ message, severity }),
}))
const downloaded = vi.fn()
vi.mock('../../lib/download', () => ({ download: (...args: unknown[]) => downloaded(...args) }))

const { InfoPage } = await import('./InfoPage')

globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

beforeEach(() => {
  pushed.length = 0
  updateCheck.mockReset()
  saveSettings.mockClear()
  downloaded.mockReset()
  localStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  serveFrom('http://localhost:3000/')
})

function serveFrom(url: string) {
  ;(window as unknown as { jsdom: { reconfigure(options: { url: string }): void } }).jsdom.reconfigure({ url })
}

/** A desktop window, with the runtime's endpoint behind fetch. */
function desktop() {
  serveFrom('http://wails.localhost/')
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }))
}

/** The addresses the tile handed to the runtime's Browser.OpenURL. */
function opened(fetch: ReturnType<typeof desktop>): string[] {
  return fetch.mock.calls
    .filter(([path]) => path === '/wails/runtime')
    .map(([, init]) => JSON.parse(String(init?.body)))
    .filter((body) => body.object === 9 && body.method === 0)
    .map((body) => body.args.url)
}

const windowSettings: WindowSettings = {
  tray: false,
  closeToTray: false,
  minimiseToTray: false,
  startWithSystem: false,
  canStartWithSystem: true,
  autoUpdate: false,
  updatesFromStore: false,
  shadowAlways: false,
  canShadowAlways: false,
  notOnBattery: false,
  notOnMetered: false,
  canHoldOnPower: false,
}

// A build with no window of its own: the container, or the web page beside it.
const server = { window: null, onWindow: () => {} }

async function click(name: string | RegExp, role = 'button') {
  await act(async () => {
    fireEvent.click(screen.getByRole(role, { name }))
  })
}


const titles = () => [...document.querySelectorAll('[data-glim$="Card"]')].map((card) => card.getAttribute('data-glim'))

describe('the Info tile', () => {
  it('stands in four cards: Version, Components, Help and About', async () => {
    render(<InfoPage version="v1.8.0" {...server} />)
    await screen.findByRole('link', { name: '1.75.2' })
    const order = titles().filter((name) => name !== 'Card')
    expect(order[0]).toBe('InfoVersionCard')
    expect(order[1]).toBe('InfoComponentsCard')
    expect(order.at(-1)).toBe('InfoAboutCard')
    expect(screen.getByText('About')).toBeTruthy()
    expect(screen.queryByText('About ArrowLoop')).toBeNull()
  })

  it('shows the app alone in the Version card, its number opening the newest release', async () => {
    render(<InfoPage version="v1.8.0" {...server} />)
    const card = document.querySelector('[data-glim="InfoVersionCard"]') as HTMLElement
    const number = await within(card).findByRole('link', { name: '1.8.0' })
    expect(number.getAttribute('href')).toBe('https://github.com/junkerderprovinz/arrowloop/releases/latest')
    expect(within(card).queryByText('rclone')).toBeNull()
  })

  it('lists rclone and GlimStone in the Components card, what they are behind the (i)', async () => {
    render(<InfoPage version="v1.8.0" {...server} />)
    const card = document.querySelector('[data-glim="InfoComponentsCard"]') as HTMLElement
    const rclone = await within(card).findByRole('link', { name: '1.75.2' })
    expect(rclone.getAttribute('href')).toBe('https://github.com/rclone/rclone/releases/latest')
    expect(within(card).getByRole('link', { name: GLIMSTONE_VERSION }).getAttribute('href')).toBe(
      'https://github.com/junkerderprovinz/glimstone/releases/latest',
    )
    expect(card.querySelector('.glim-version-sub')).toBeNull()
    expect(within(card).queryByText('PommelPorter')).toBeNull()
    expect(within(card).queryByRole('switch')).toBeNull()
  })

  it('lists age beside rclone, with what it encrypts behind the (i)', async () => {
    render(<InfoPage version="v1.8.0" {...server} />)
    const card = document.querySelector('[data-glim="InfoComponentsCard"]') as HTMLElement
    const age = await within(card).findByRole('link', { name: '1.4.0' })
    expect(age.getAttribute('href')).toBe('https://github.com/FiloSottile/age/releases/latest')
    expect(within(card).getByLabelText(/encryption for the data ArrowLoop keeps/)).toBeTruthy()
  })

  it('links Adiantum to its tags, since it publishes no releases', async () => {
    render(<InfoPage version="v1.8.0" {...server} />)
    const card = document.querySelector('[data-glim="InfoComponentsCard"]') as HTMLElement
    const adiantum = await within(card).findByRole('link', { name: '1.1.1' })
    expect(adiantum.getAttribute('href')).toBe('https://github.com/lukechampine/adiantum/tags')
    expect(within(card).getByLabelText(/encryption for the databases/)).toBeTruthy()
  })

  it('lists ParleyPort second to last above GlimStone, what each does behind the (i)', async () => {
    render(<InfoPage version="v1.8.0" {...server} />)
    const card = document.querySelector('[data-glim="InfoComponentsCard"]') as HTMLElement
    const parleyport = await within(card).findByRole('link', { name: '1.4.1' })
    expect(parleyport.getAttribute('href')).toBe('https://github.com/junkerderprovinz/parleyport/releases/latest')
    expect(within(card).getByRole('link', { name: '0.5.15' }).getAttribute('href')).toBe(
      'https://github.com/yggdrasil-network/yggdrasil-go/releases/latest',
    )
    const names = [...card.querySelectorAll('.glim-version-part')].map((n) => n.textContent)
    expect(names).toEqual(['Adiantum', 'age', 'rclone', 'Yggdrasil', 'ParleyPort', 'GlimStone'])
    expect(within(card).getByLabelText(/pairs your ArrowLoop instances/)).toBeTruthy()
    expect(within(card).getByLabelText(/carries files directly between paired devices/)).toBeTruthy()
  })

  it('leaves out ParleyPort and Yggdrasil on an engine that names neither', async () => {
    versions.mockResolvedValueOnce({ arrowloop: 'v1.8.0', rclone: 'v1.75.2', age: 'v1.4.0', go: 'go1.27.1' })
    render(<InfoPage version="v1.8.0" {...server} />)
    const card = document.querySelector('[data-glim="InfoComponentsCard"]') as HTMLElement
    await within(card).findByRole('link', { name: '1.75.2' })
    const names = [...card.querySelectorAll('.glim-version-part')].map((n) => n.textContent)
    expect(names).toEqual(['age', 'rclone', 'GlimStone'])
  })

  it('names the installer of a desktop build above GlimStone, which always comes last', async () => {
    versions.mockResolvedValueOnce({ arrowloop: 'v1.8.0', rclone: 'v1.75.2', go: 'go1.27.1', deployment: 'desktop', installer: 'v1.2.5' })
    render(<InfoPage version="v1.8.0" window={windowSettings} onWindow={() => {}} />)
    const card = document.querySelector('[data-glim="InfoComponentsCard"]') as HTMLElement
    await within(card).findByText('PommelPorter')
    const names = [...card.querySelectorAll('.glim-version-part')].map((n) => n.textContent)
    expect(names).toEqual(['rclone', 'PommelPorter', 'GlimStone'])
  })

  it('keeps ParleyPort between the installer and GlimStone on a desktop build', async () => {
    versions.mockResolvedValueOnce({
      arrowloop: 'v1.8.0',
      rclone: 'v1.75.2',
      parleyport: 'v1.4.1',
      go: 'go1.27.1',
      deployment: 'desktop',
      installer: 'v1.2.5',
    })
    render(<InfoPage version="v1.8.0" window={windowSettings} onWindow={() => {}} />)
    const card = document.querySelector('[data-glim="InfoComponentsCard"]') as HTMLElement
    await within(card).findByText('PommelPorter')
    const names = [...card.querySelectorAll('.glim-version-part')].map((n) => n.textContent)
    expect(names).toEqual(['rclone', 'PommelPorter', 'ParleyPort', 'GlimStone'])
  })

  it('counts what is new on the one button to the changes', async () => {
    localStorage.setItem('arrowloop.whatsNew', JSON.stringify({ version: 'dev', from: '', seen: [] }))
    render(<InfoPage version="v1.8.0" {...server} />)
    await screen.findByRole('link', { name: '1.75.2' })
    expect(screen.getByRole('button', { name: `What's new · ${CHANGES.length}` })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Release notes' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^New/ })).toBeNull()
  })

  it('says it has not looked yet before the first check, and offers the check', async () => {
    render(<InfoPage version="v1.8.0" {...server} />)
    expect(await screen.findByText('Not checked yet')).toBeTruthy()
    expect(screen.queryByText('Up to date')).toBeNull()
    expect(screen.getByRole('button', { name: 'Check for updates' })).toBeTruthy()
  })

  it('says where the updates stand and when the server last looked', async () => {
    versions.mockResolvedValueOnce({ arrowloop: 'v1.8.0', rclone: 'v1.75.2', go: 'go1.27.1', checkedAt: new Date(Date.now() - 3 * 60_000).toISOString() })
    render(<InfoPage version="v1.8.0" {...server} />)
    expect(await screen.findByText('Last checked 3 minutes ago')).toBeTruthy()
    expect(screen.getByText('Up to date')).toBeTruthy()
  })

  it("says why an update check could not run, in the reader's words", async () => {
    updateCheck.mockRejectedValue(new ApiError('GitHub answered HTTP 403', 502, 'rate-limited'))
    render(<InfoPage version="v1.8.0" {...server} />)
    await click('Check for updates')
    await waitFor(() => expect(screen.getByText('Check failed')).toBeTruthy())
    expect(screen.getByText('GitHub is turning away requests from this address for now. Try again in an hour.')).toBeTruthy()
  })

  it('leads a container to the guide once a newer release is out, and opens its notes', async () => {
    updateCheck.mockResolvedValue({ current: 'v1.8.0', latest: 'v1.9.0', updateAvailable: true, releaseUrl: '' })
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<InfoPage version="v1.8.0" {...server} />)
    await click('Check for updates')
    await waitFor(() => expect(screen.getByText('Update to 1.9.0 available')).toBeTruthy())
    expect(screen.queryByRole('button', { name: 'Check for updates' })).toBeNull()
    await click('How to update')
    await click("What's new")
    expect(open.mock.calls.map((c) => c[0])).toEqual([
      'https://junkerderprovinz.github.io/arrowloop/installing/#updates',
      'https://github.com/junkerderprovinz/arrowloop/releases/tag/v1.9.0',
    ])
  })

  it('names the newer release the daily check found', async () => {
    versions.mockResolvedValueOnce({ arrowloop: 'v1.8.0', rclone: 'v1.75.2', go: 'go1.27.1', deployment: 'container', newRelease: 'v1.9.0' })
    render(<InfoPage version="v1.8.0" {...server} />)
    expect(await screen.findByText('Update to 1.9.0 available')).toBeTruthy()
  })

  it('gives a container one switch, updating automatically, and none to check for updates', async () => {
    versions.mockResolvedValueOnce({ arrowloop: 'v1.8.0', rclone: 'v1.75.2', go: 'go1.27.1', deployment: 'container' })
    render(<InfoPage version="v1.8.0" {...server} />)
    await screen.findByRole('switch', { name: 'Update automatically' })
    expect(screen.getAllByRole('switch')).toHaveLength(1)
  })

  it('greys out updating automatically in a container and says why', async () => {
    versions.mockResolvedValueOnce({ arrowloop: 'v1.8.0', rclone: 'v1.75.2', go: 'go1.27.1', deployment: 'container' })
    render(<InfoPage version="v1.8.0" {...server} />)
    const toggle = await screen.findByRole('switch', { name: 'Update automatically' })
    expect(toggle.getAttribute('aria-disabled')).toBe('true')
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    const reason = document.getElementById(toggle.getAttribute('aria-describedby')!)
    expect(reason?.textContent).toBe("A container can't replace itself from inside. Update it the way you set it up.")
    fireEvent.click(toggle)
    expect(saveSettings).not.toHaveBeenCalled()
  })

  it('says in the (i) of the refused switch what updating automatically does', async () => {
    versions.mockResolvedValueOnce({ arrowloop: 'v1.8.0', rclone: 'v1.75.2', go: 'go1.27.1', deployment: 'container' })
    render(<InfoPage version="v1.8.0" {...server} />)
    await screen.findByRole('switch', { name: 'Update automatically' })
    const card = document.querySelector('[data-glim="InfoVersionCard"]') as HTMLElement
    const bubble = card.querySelector('[data-glim-label="Update automatically"] [data-glim="InfoBubble"]')
    expect(bubble?.getAttribute('aria-label')).toMatch(/^Once a day ArrowLoop looks for a new version/)
  })

  it('greys out updating automatically on a server as well and says why', async () => {
    versions.mockResolvedValueOnce({ arrowloop: 'v1.8.0', rclone: 'v1.75.2', go: 'go1.27.1', deployment: 'server' })
    render(<InfoPage version="v1.8.0" {...server} />)
    const toggle = await screen.findByRole('switch', { name: 'Update automatically' })
    expect(toggle.getAttribute('aria-disabled')).toBe('true')
    const reason = document.getElementById(toggle.getAttribute('aria-describedby')!)
    expect(reason?.textContent).toBe("This installation can't replace itself. Update it the way you set it up.")
    expect(screen.getAllByRole('switch')).toHaveLength(1)
  })

  it('lets the desktop app update now, follows the download and restarts into it', async () => {
    updateCheck.mockResolvedValue({ current: 'v1.8.0', latest: 'v1.9.0', updateAvailable: true, releaseUrl: '' })
    windowUpdate.mockResolvedValueOnce({ busy: false, percent: -1 }).mockResolvedValue({ busy: true, percent: 40 })
    render(<InfoPage version="v1.8.0" window={windowSettings} onWindow={() => {}} />)
    await screen.findByRole('link', { name: '1.75.2' })
    await click('Check for updates')
    await click('Update now')
    expect(startUpdate).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.getByRole('progressbar')).toBeTruthy())

    windowUpdate.mockResolvedValue({ busy: false, percent: 100, ready: '1.9.0' })
    await waitFor(() => expect(screen.getByText('1.9.0 is ready')).toBeTruthy(), { timeout: 3000 })
    await click('Restart now')
    expect(restart).toHaveBeenCalledTimes(1)
  })

  it('says the desktop app is up to date when Update now finds nothing newer', async () => {
    updateCheck.mockResolvedValue({ current: 'v1.8.0', latest: 'v1.9.0', updateAvailable: true, releaseUrl: '' })
    windowUpdate.mockResolvedValueOnce({ busy: false, percent: -1 }).mockResolvedValue({ busy: true, percent: -1 })
    render(<InfoPage version="v1.8.0" window={windowSettings} onWindow={() => {}} />)
    await screen.findByRole('link', { name: '1.75.2' })
    await click('Check for updates')
    await click('Update now')

    windowUpdate.mockResolvedValue({ busy: false, percent: -1, current: true })
    await waitFor(() => expect(screen.getByText('Up to date')).toBeTruthy(), { timeout: 3000 })
    expect(screen.queryByRole('button', { name: 'Update now' })).toBeNull()
  })

  it("says in the reader's words that the desktop app refused an unsigned version", async () => {
    updateCheck.mockResolvedValue({ current: 'v1.8.0', latest: 'v1.9.0', updateAvailable: true, releaseUrl: '' })
    windowUpdate.mockResolvedValueOnce({ busy: false, percent: -1 }).mockResolvedValue({ busy: true, percent: -1 })
    render(<InfoPage version="v1.8.0" window={windowSettings} onWindow={() => {}} />)
    await screen.findByRole('link', { name: '1.75.2' })
    await click('Check for updates')
    await click('Update now')

    windowUpdate.mockResolvedValue({ busy: false, percent: -1, failed: 'release 1.9.0 has no checksums.txt.sig', failedCode: 'unsigned' })
    await waitFor(() => expect(screen.getByText('Check failed')).toBeTruthy(), { timeout: 3000 })
    expect(screen.getByText(/^The new version is missing ArrowLoop's signature/)).toBeTruthy()
    expect(screen.queryByText(/checksums/)).toBeNull()
  })

  it('carries the update switch of the desktop app under its number', async () => {
    const onWindow = vi.fn()
    render(<InfoPage version="v1.8.0" window={windowSettings} onWindow={onWindow} />)
    await screen.findByRole('link', { name: '1.75.2' })
    fireEvent.click(screen.getByRole('switch', { name: 'Update automatically' }))
    expect(onWindow).toHaveBeenCalledWith({ ...windowSettings, autoUpdate: true })
  })

  it('says a Flatpak updates through Flatpak and offers neither a switch nor a check', async () => {
    render(<InfoPage version="v1.8.0" window={{ ...windowSettings, updatesFromStore: true }} onWindow={() => {}} />)
    await screen.findByRole('link', { name: '1.75.2' })
    expect(screen.getByText('Updates come through Flatpak.')).toBeTruthy()
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Check for updates' })).toBeNull()
  })

  it('leads a Flatpak to the repository it updates from', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<InfoPage version="v1.8.0" window={{ ...windowSettings, updatesFromStore: true }} onWindow={() => {}} />)
    await click(/Flatpak repository/)
    expect(open.mock.calls[0]?.[0]).toBe('https://junkerderprovinz.github.io/arrowloop/installing/desktop/#flatpak')
  })

  it('offers the Flatpak repository only to a Flatpak', async () => {
    render(<InfoPage version="v1.8.0" window={windowSettings} onWindow={() => {}} />)
    await screen.findByRole('link', { name: '1.75.2' })
    expect(screen.queryByRole('button', { name: /Flatpak repository/ })).toBeNull()
  })

  it('names no store for a phone it reaches, which may have come from any of them', async () => {
    versions.mockResolvedValueOnce({ arrowloop: 'v1.8.0', rclone: 'v1.75.2', go: 'go1.27.1', deployment: 'phone' })
    render(<InfoPage version="v1.8.0" {...server} />)
    expect(await screen.findByText('Updates come through the store you got the app from.')).toBeTruthy()
  })

  it('hands the bug report to the browser as a zip and leaves the clipboard alone', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<InfoPage version="v1.8.0" {...server} />)
    const report = screen.getByRole('button', { name: /Bug report/ })
    expect(report.textContent).toContain('Download')
    await click(/Bug report/)
    await waitFor(() => expect(downloaded).toHaveBeenCalledTimes(1))
    expect(downloaded.mock.calls[0]?.[0]).toMatch(/^arrowloop-diagnostics-\d{4}-\d\d-\d\d\.zip$/)
    expect(downloaded.mock.calls[0]?.[1]).toBeInstanceOf(Blob)
    expect(writeText).not.toHaveBeenCalled()
    expect(report.textContent).toContain('Download')
    expect(pushed).toHaveLength(0)
  })

  it("shows the server's refusal of the bug report once, in its own words", async () => {
    diagnostics.mockRejectedValueOnce(new ApiError('this interface is password protected, sign in first', 401, 'signInFirst'))
    render(<InfoPage version="v1.8.0" {...server} />)
    await click(/Bug report/)
    await waitFor(() => expect(pushed).toHaveLength(1))
    expect(pushed[0].message).toContain('sign in first')
    expect(pushed[0].severity).toBe('fail')
    expect(downloaded).not.toHaveBeenCalled()
  })

  it('reaches GitHub, Discord and the manual through the system in the desktop build', async () => {
    const fetch = desktop()
    const open = vi.spyOn(window, 'open')
    render(<InfoPage version="v1.0.0" {...server} />)
    await click('GitHub')
    await click('Discord')
    await click(/Manual/)
    await click('1.8.0', 'link')
    expect(opened(fetch)).toEqual([
      'https://github.com/junkerderprovinz/arrowloop',
      'https://discord.gg/XpMW5dgVRa',
      'https://junkerderprovinz.github.io/arrowloop/',
      'https://github.com/junkerderprovinz/arrowloop/releases/latest',
    ])
    expect(open).not.toHaveBeenCalled()
  })

  it('offers no mail route', () => {
    render(<InfoPage version="v1.0.0" {...server} />)
    expect(screen.queryByRole('button', { name: /mail/i })).toBeNull()
    expect(screen.getByText(/Problems, wishes or suggestions/).textContent).not.toMatch(/mail/i)
  })

  it('opens a new tab in a browser', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<InfoPage version="v1.0.0" {...server} />)
    await click('GitHub')
    expect(open).toHaveBeenCalledWith('https://github.com/junkerderprovinz/arrowloop', '_blank', 'noopener,noreferrer')
  })
})
