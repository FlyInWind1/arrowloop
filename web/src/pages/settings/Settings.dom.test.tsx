// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { RawJob, Settings } from '../../lib/api'

const saveSettings = vi.fn((s: Settings) => Promise.resolve(s))
const testNotify = vi.fn((_channel: unknown) =>
  Promise.resolve({ ok: true } as { ok: boolean; code?: string; status?: number; reason?: string }),
)
let stored: Settings = {}
let jobs: RawJob[] = []
const saveConfig = vi.fn((next: RawJob[]) => Promise.resolve({ jobs: next }))

vi.mock('../../lib/api', async (actual) => ({
  ...(await actual<typeof import('../../lib/api')>()),
  api: {
    settings: () => Promise.resolve(stored),
    saveSettings: (s: Settings) => saveSettings(s),
    jobs: () => Promise.resolve([{ name: 'photos' }]),
    config: () => Promise.resolve({ jobs }),
    saveConfig: (next: RawJob[]) => saveConfig(next),
    testNotify: (channel: unknown) => testNotify(channel),
  },
}))

const { SyncPage } = await import('./SyncPage')
const { NotificationsPage } = await import('./NotificationsPage')
const { SafetyPage } = await import('./SafetyPage')
const { TargetsTile } = await import('./TargetsTile')
const { setNavPin } = await import('../../lib/navPins')

// jsdom cannot measure elements, which the selectors ask for.
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver
Element.prototype.scrollIntoView ??= () => undefined
window.matchMedia ??= ((media: string) => ({
  matches: false,
  media,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
})) as unknown as typeof window.matchMedia

beforeEach(() => {
  saveSettings.mockClear()
  testNotify.mockClear()
  stored = {}
  jobs = [{ name: 'photos' }]
  saveConfig.mockClear()
  localStorage.clear()
})
afterEach(cleanup)

describe('a settings tile', () => {
  it('saves a change made just before the tile closes', async () => {
    const { unmount } = render(<SyncPage />)
    fireEvent.click(await screen.findByRole('switch', { name: 'Pause automatic runs' }))
    unmount()

    expect(saveSettings).toHaveBeenCalledTimes(1)
    expect(saveSettings.mock.calls[0]![0].pauseAutomatic).toBe(true)
  })

  it('sends a settled change once', async () => {
    const { unmount } = render(<SyncPage />)
    fireEvent.click(await screen.findByRole('switch', { name: 'Pause automatic runs' }))
    await waitFor(() => expect(saveSettings).toHaveBeenCalledTimes(1), { timeout: 2000 })
    unmount()

    expect(saveSettings).toHaveBeenCalledTimes(1)
  })
})

describe('two tiles', () => {
  it('keep a change made on one when the other is changed right after', async () => {
    // The engine takes a moment over a save, and a read before then gets the old settings.
    saveSettings.mockImplementation(
      (s: Settings) =>
        new Promise((done) =>
          setTimeout(() => {
            stored = { ...stored, ...s }
            done(stored)
          }, 50),
        ),
    )
    const sync = render(<SyncPage />)
    const attempts = await screen.findByRole('spinbutton', { name: 'Further attempts' })
    fireEvent.change(attempts, { target: { value: '5' } })
    fireEvent.blur(attempts)
    sync.unmount()

    render(<SafetyPage />)
    fireEvent.click(await screen.findByRole('switch', { name: 'Report notes too' }))
    await waitFor(() => expect(saveSettings).toHaveBeenCalledTimes(2), { timeout: 2000 })
    await waitFor(() => expect(stored).toMatchObject({ retry: { attempts: 5 }, anomalies: { notifyNotes: true } }))
    saveSettings.mockImplementation((s: Settings) => Promise.resolve(s))
  })
})

describe('a stored secret', () => {
  it('shows as saved and keeps the saved one until something new is typed', async () => {
    stored = { notify: { channels: [{ id: 'd', kind: 'discord', enabled: true, discord: { url: '********' } }] } }
    const { unmount } = render(<NotificationsPage />)
    fireEvent.click(within(await screen.findByRole('group', { name: 'Discord' })).getByRole('button', { name: 'Edit' }))
    expect(await screen.findByText('Saved')).toBeTruthy()
    expect(screen.queryByLabelText('Address')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    fireEvent.click(screen.getByRole('button', { name: 'Keep the saved one' }))
    unmount()

    expect(saveSettings.mock.calls.at(-1)?.[0].notify?.channels?.[0]?.discord?.url).toBe('********')
  })
})

describe('the anomalies switch', () => {
  it('takes the notes away and keeps the held message', async () => {
    const { unmount } = render(<SafetyPage />)
    fireEvent.click(await screen.findByRole('switch', { name: 'Anomalies' }))
    expect(screen.queryByText('Failed runs in a row')).toBeNull()
    expect(screen.queryByRole('switch', { name: 'Report notes too' })).toBeNull()
    expect(screen.getByRole('switch', { name: 'Report a held job' })).toBeTruthy()
    unmount()

    expect(saveSettings.mock.calls.at(-1)?.[0].anomalies?.off).toBe(true)
  })
})

describe('the monthly check', () => {
  it('is on until somebody turns it off', async () => {
    const { unmount } = render(<SafetyPage />)
    const check = await screen.findByRole('switch', { name: 'Check files every month' })
    expect(check.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(check)
    unmount()

    expect(saveSettings.mock.calls.at(-1)?.[0].autoCheck).toEqual({ off: true })
  })

  it('closes the card of the notes, whether they are on or off', async () => {
    render(<SafetyPage />)
    const last = () => screen.getAllByRole('switch').at(-1)?.getAttribute('aria-label')
    await screen.findByRole('switch', { name: 'Report notes too' })
    expect(last()).toBe('Check files every month')
    fireEvent.click(screen.getByRole('switch', { name: 'Anomalies' }))
    expect(last()).toBe('Check files every month')
  })
})

describe('the Targets tile', () => {
  it('draws the whole page under its card while the page is not in the sidebar', () => {
    render(<TargetsTile page={<p>the targets page</p>} shares={false} />)
    expect(screen.getByText('the targets page')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull()
  })

  it('leaves the page to the sidebar once pinned and leads there', () => {
    render(<TargetsTile page={<p>the targets page</p>} shares={false} />)
    act(() => setNavPin('targets', true))
    expect(screen.queryByText('the targets page')).toBeNull()
    expect(screen.getByRole('switch', { name: 'Also show in the sidebar' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    expect(window.location.pathname).toBe('/targets')
    window.history.replaceState(null, '', '/')
  })
})

describe('the notification channels', () => {
  it('keep what a switched-off channel holds', async () => {
    stored = {
      notify: {
        channels: [
          { id: 'mail', kind: 'smtp', enabled: true, smtp: { host: 'mail.example.org', from: 'a@example.org', to: 'b@example.org', password: '********' } },
        ],
      },
    }
    const { unmount } = render(<NotificationsPage />)
    fireEvent.click(within(await screen.findByRole('group', { name: 'Email' })).getByRole('button', { name: 'Edit' }))
    expect(await screen.findByDisplayValue('mail.example.org')).toBeTruthy()

    fireEvent.click(screen.getByRole('switch', { name: 'Send here' }))
    expect(screen.queryByDisplayValue('mail.example.org')).toBeNull()
    unmount()

    const mail = saveSettings.mock.calls.at(-1)?.[0].notify?.channels?.[0]
    expect(mail).toMatchObject({ enabled: false, smtp: { host: 'mail.example.org', password: '********' } })
  })

  it("send a test of what the channel holds and say why it failed in the reader's own words", async () => {
    stored = { notify: { channels: [{ id: 'phone', kind: 'ntfy', enabled: true, ntfy: { url: '********' } }] } }
    testNotify.mockResolvedValueOnce({ ok: false, code: 'rejected', status: 403, reason: 'the server answered 403 Forbidden' })
    render(<NotificationsPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Send a test' }))

    expect(await screen.findByText('The server turned the message down. (HTTP 403)')).toBeTruthy()
    expect(testNotify).toHaveBeenCalledWith(expect.objectContaining({ id: 'phone', kind: 'ntfy', ntfy: { url: '********' } }))
  })

  it('add a channel of the chosen service under an id of its own', async () => {
    stored = { notify: { channels: [{ id: 'discord', kind: 'discord', enabled: true, discord: { url: '********' } }] } }
    const { unmount } = render(<NotificationsPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add a channel' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discord' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))
    unmount()

    const channels = saveSettings.mock.calls.at(-1)?.[0].notify?.channels
    expect(channels?.map((c) => c.id)).toEqual(['discord', 'discord-2'])
    expect(channels?.[1]).toMatchObject({ kind: 'discord', enabled: true, on: 'failure' })
  })

  it('give each channel its own when', async () => {
    stored = {
      notify: {
        channels: [
          { id: 'a', kind: 'slack', enabled: true, on: 'failure', slack: { url: '********' } },
          { id: 'b', kind: 'slack', enabled: true, on: 'always', slack: { url: '********' } },
        ],
      },
    }
    const { unmount } = render(<NotificationsPage />)
    const rows = await screen.findAllByRole('group', { name: 'Slack' })
    expect(rows.map((row) => row.querySelector('.glim-connection-status')?.textContent)).toEqual(['When a run fails', 'After every run'])
    fireEvent.click(within(rows[0]!).getByRole('button', { name: 'Edit' }))
    const tab = within(await screen.findByRole('dialog')).getByRole('tab', { name: 'After every run' })
    expect(tab.getAttribute('aria-selected')).toBe('false')
    fireEvent.click(tab)
    unmount()

    const channels = saveSettings.mock.calls.at(-1)?.[0].notify?.channels
    expect(channels?.map((c) => c.on)).toEqual(['always', 'always'])
  })
})

describe('what every job carries itself', () => {
  it('has no place on the sync or safety pages', async () => {
    const { unmount } = render(<SyncPage />)
    await screen.findByRole('switch', { name: 'Pause automatic runs' })
    for (const gone of ['Direction', 'Schedule', 'Carry empty folders', 'Files at once', 'Exceptions']) expect(screen.queryByText(gone)).toBeNull()
    unmount()

    render(<SafetyPage />)
    await screen.findByRole('switch', { name: 'Anomalies' })
    expect(screen.queryByRole('spinbutton', { name: 'Brake only above this many files' })).toBeNull()
  })

  it('is never sent with the settings', async () => {
    const { unmount } = render(<SyncPage />)
    fireEvent.click(await screen.findByRole('switch', { name: 'Pause automatic runs' }))
    unmount()
    expect(saveSettings.mock.calls[0]![0]).not.toHaveProperty('defaults')
  })
})
// The first import of the whole Settings page can outlast the default timeout on a busy machine.
describe('the settings search', { timeout: 20000 }, () => {
  async function syncTile(extra?: ReactNode) {
    const { Settings } = await import('./Settings')
    const { settingsTiles } = await import('./tiles')
    window.history.replaceState(null, '', '/settings/sync')
    render(
      <>
        <Settings
          tile="sync"
          tiles={settingsTiles(true)}
          look={{} as never}
          version="1.0.0"
          window={null}
          onWindow={() => undefined}
          targets={null}
          instances={null}
        />
        {extra}
      </>,
    )
    await screen.findByRole('switch', { name: 'Pause automatic runs' })
  }

  it('leaves the focus in an open window on Ctrl+K and the slash', async () => {
    const { Dialog } = await import('../../components/Dialog')
    await syncTile(
      <Dialog title="Edit" onClose={() => undefined}>
        <button type="button">Inside</button>
      </Dialog>,
    )
    const inside = screen.getByRole('button', { name: 'Inside' })
    inside.focus()
    fireEvent.keyDown(inside, { key: 'k', ctrlKey: true })
    fireEvent.keyDown(inside, { key: '/' })
    expect(document.activeElement).toBe(inside)
    window.history.replaceState(null, '', '/')
  })

  it('opens and closes from the magnifier in the rail', async () => {
    const { Sidebar } = await import('../../components/Sidebar')
    const counts = { running: 0, conflicts: 0, trash: 0, findings: 0 }
    const extras = { dashboard: false, targets: false, instances: false, anomalies: false }
    await syncTile(<Sidebar extras={extras} counts={counts} pathname="/settings/sync" mode="textGlyph" signOut={false} />)
    const magnifier = screen.getByRole('button', { name: 'Search settings' })
    expect(magnifier.getAttribute('data-tip')).toBe('Search')
    expect(magnifier.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(magnifier)
    const field = screen.getByRole('combobox', { name: 'Search settings' })
    expect(document.activeElement).toBe(field)
    expect(magnifier.getAttribute('aria-expanded')).toBe('true')
    fireEvent.change(field, { target: { value: 'pause' } })
    fireEvent.click(magnifier)
    expect(screen.queryByRole('combobox')).toBeNull()

    fireEvent.click(magnifier)
    expect(screen.getByRole<HTMLInputElement>('combobox').value).toBe('')
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' })
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(magnifier.getAttribute('aria-expanded')).toBe('false')
    window.history.replaceState(null, '', '/')
  })

  it('on the tile already open, scrolls a result to its card and rings it', async () => {
    const { openSetting, takeJump } = await import('./SettingsSearch')
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined)
    await syncTile()
    act(() => openSetting('sync', { card: 'Automatic runs' }))
    await waitFor(() => expect(scrolled).toHaveBeenCalled())
    expect((scrolled.mock.contexts[0] as HTMLElement).classList.contains('glim-search-hit')).toBe(true)
    expect(takeJump()).toBeNull()
    scrolled.mockRestore()
    window.history.replaceState(null, '', '/')
  })
})
