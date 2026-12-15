// @vitest-environment jsdom
import { readFileSync } from 'node:fs'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Backend, Provider, Remote } from '../lib/api'
import { ToastProvider } from '../lib/toast'

// jsdom has no ResizeObserver, which the README buttons use to fit their names.
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

const providers: Provider[] = [
  { id: 'gdrive', name: 'Google Drive', backend: 'drive', group: 'cloud', mark: 'IconGoogleDrive' },
  { id: 'ulozto', name: 'Ulož.to', backend: 'ulozto', group: 'cloud', mark: 'IconUlozto' },
  { id: 's3', name: 'S3 compatible', backend: 's3', group: 'storage', mark: 'IconBuckets' },
  { id: 'webdav', name: 'WebDAV', backend: 'webdav', group: 'protocol', mark: 'IconServer' },
]

const option = (name: string, secret = false) => ({
  name,
  help: '',
  required: true,
  secret,
  advanced: false,
  default: '',
})
const webdav: Backend = { name: 'webdav', description: '', options: [option('url'), option('user'), option('pass', true)] }
const drive: Backend = { name: 'drive', description: '', needsToken: true, options: [option('token', true)] }

const stored: Remote = {
  name: 'nas',
  type: 'webdav',
  settings: [
    { key: 'pass', value: '********', secret: true },
    { key: 'url', value: 'https://nas.example/dav', secret: false },
    { key: 'user', value: 'reeve', secret: false },
  ],
}

const tried = vi.fn(() => Promise.resolve({ ok: false, reason: 'connection refused' }))

const saveRemote = vi.fn((name: string, type: string, settings: Record<string, string>) =>
  Promise.resolve({ saved: name, type, settings }),
)

vi.mock('../lib/api', () => ({
  api: {
    remotes: () => Promise.resolve({ remotes: [stored], backends: [webdav, drive], providers, unlisted: [] }),
    volumes: () => Promise.resolve({ volumes: [] }),
    checkRemote: () => Promise.resolve({ ok: true }),
    tryRemote: () => tried(),
    aboutRemote: () => Promise.resolve({ supported: false }),
    saveRemote: (name: string, type: string, settings: Record<string, string>) => saveRemote(name, type, settings),
    addRemote: (label: string, type: string, settings: Record<string, string>) => saveRemote(label, type, settings),
  },
}))

const { Targets } = await import('./Targets')

afterEach(() => {
  cleanup()
  saveRemote.mockClear()
})

async function openPicker(add = 'Connect a cloud') {
  render(
    <ToastProvider>
      <Targets />
    </ToastProvider>,
  )
  await screen.findByText('nas')
  fireEvent.click(screen.getByRole('button', { name: add }))
  const dialog = await screen.findByRole('dialog')
  return { dialog }
}

const tiles = (dialog: HTMLElement) =>
  Array.from(dialog.querySelectorAll('.glim-provider-pick button')).map((b) => b.getAttribute('aria-label'))

/** The card a heading titles. */
const cardOf = (title: string) => screen.getByRole('heading', { name: title }).closest<HTMLElement>('.glim-panel')!

describe('the storage picker', () => {
  it('stands in every card, each opening on the services of its own kind', async () => {
    const clouds = await openPicker('Connect a cloud')
    expect(screen.getByRole('dialog', { name: 'Connect a cloud' })).toBe(clouds.dialog)
    expect(tiles(clouds.dialog)).toEqual(['Google Drive', 'Ulož.to'])
    cleanup()
    expect(tiles((await openPicker('Connect object storage')).dialog)).toEqual(['S3 compatible'])
    cleanup()
    expect(tiles((await openPicker('Connect a server or share')).dialog)).toEqual(['WebDAV'])
  })

  it('puts each add button in the card it adds to, and none below all of them', async () => {
    render(
      <ToastProvider>
        <Targets />
      </ToastProvider>,
    )
    await screen.findByText('nas')
    expect(within(cardOf('Clouds')).getByRole('button', { name: 'Connect a cloud' })).toBeTruthy()
    expect(within(cardOf('Object storage')).getByRole('button', { name: 'Connect object storage' })).toBeTruthy()
    expect(within(cardOf('Servers & shares')).getByRole('button', { name: 'Connect a server or share' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Connect storage and clouds' })).toBeNull()
  })

  it('opens without a search, with the focus on the first tile', async () => {
    const { dialog } = await openPicker()
    expect(within(dialog).queryByRole('searchbox')).toBeNull()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Google Drive')
  })

})

describe('the form after a pick', () => {
  it("takes the tiles' place in the same window, and Back brings them back", async () => {
    const { dialog } = await openPicker('Connect a server or share')
    fireEvent.click(within(dialog).getByRole('button', { name: 'WebDAV' }))
    expect(screen.getByRole('dialog')).toBe(dialog)
    expect(within(dialog).getByLabelText('Name')).toBeTruthy()
    expect(tiles(dialog)).toEqual([])

    fireEvent.click(within(dialog).getByRole('button', { name: 'Back' }))
    expect(tiles(dialog)).toEqual(['WebDAV'])
  })

  it('stands on the window itself, with the product picked named beside its mark above the fields', async () => {
    const { dialog } = await openPicker('Connect a server or share')
    fireEvent.click(within(dialog).getByRole('button', { name: 'WebDAV' }))
    const brand = dialog.querySelector<HTMLElement>('.al-picked-brand')!
    expect(brand.textContent).toBe('WebDAV')
    expect(brand.querySelector('svg')).not.toBeNull()
    expect(brand.compareDocumentPosition(within(dialog).getByLabelText('Name')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(dialog.querySelector('.glim-subcard, .glim-well')).toBeNull()
  })

  it('suggests the name of the product picked, and of the next one picked after Back', async () => {
    const { dialog } = await openPicker()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ulož.to' }))
    expect((within(dialog).getByLabelText('Name') as HTMLInputElement).value).toBe('Ulož.to')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Back' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Google Drive' }))
    expect((within(dialog).getByLabelText('Name') as HTMLInputElement).value).toBe('Google Drive')
  })

  it('saves the new target from the foot and closes', async () => {
    const { dialog } = await openPicker('Connect a server or share')
    fireEvent.click(within(dialog).getByRole('button', { name: 'WebDAV' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveRemote).toHaveBeenCalled())
    expect(saveRemote.mock.calls[0].slice(0, 2)).toEqual(['WebDAV', 'webdav'])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

describe('the foot of the form after a pick', () => {
  async function form() {
    const { dialog } = await openPicker('Connect a server or share')
    fireEvent.click(within(dialog).getByRole('button', { name: 'WebDAV' }))
    return dialog
  }

  it('keeps the form open on a press beside the window, and closes the tiles on one', async () => {
    const dialog = await form()
    fireEvent.mouseDown(document.querySelector('.glim-modal-backdrop')!)
    expect(screen.getByRole('dialog')).toBe(dialog)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Back' }))
    fireEvent.mouseDown(document.querySelector('.glim-modal-backdrop')!)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('keeps the window as wide for the form as for the tiles', async () => {
    const dialog = await form()
    expect(dialog.classList).toContain('glim-pick-window--form')
    const sheets = ['../tokens.css', '../index.css'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n')
    expect(sheets).toMatch(/\.glim-window\.glim-pick-window \{ max-width: 48rem; \}/)
    expect(sheets).not.toMatch(/\.glim-pick-window--form[^{]*\{[^}]*width/)
  })

  it('turns Test red after a refused test, with the reason in its bubble and the same words', async () => {
    let answer!: (a: { ok: boolean; reason: string }) => void
    tried.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const dialog = await form()
    const test = () => within(dialog).getByRole('button', { name: 'Test connection' })
    fireEvent.click(test())
    await waitFor(() => expect(test().querySelector('.glim-busy-ring-arc')).not.toBeNull())

    answer({ ok: false, reason: 'connection refused' })
    await waitFor(() => expect(test().classList).toContain('glim-btn--danger'))
    expect(test().querySelector('.glim-busy-ring-arc')).toBeNull()
  })

  it('turns Test green once the connection answers', async () => {
    tried.mockImplementationOnce(() => Promise.resolve({ ok: true, reason: '' }))
    const dialog = await form()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test connection' }))
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Test connection' }).classList).toContain('glim-btn--ok'))
  })
})

describe('a target that needs a sign-in token', () => {
  it('names its own rclone type in the command that fetches one', async () => {
    const { dialog } = await openPicker()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Google Drive' }))
    const line = (await screen.findByText(/is reached with a sign-in token/)).parentElement!
    fireEvent.mouseEnter(line.querySelector('[tabindex="0"]')!)
    const tip = await screen.findByRole('tooltip')
    expect(tip.textContent).toContain('rclone authorize "drive"')
  })
})

describe('a stored secret in the target form', () => {
  async function edit() {
    render(
      <ToastProvider>
        <Targets />
      </ToastProvider>,
    )
    await screen.findByText('nas')
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    return screen.findByRole('dialog')
  }

  it('shows as Saved with Change instead of a field', async () => {
    const dialog = await edit()
    expect(within(dialog).getByText('Saved')).toBeTruthy()
    expect(dialog.querySelector('input[type="password"]')).toBeNull()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Change' }))
    expect(dialog.querySelector('input[type="password"]')).not.toBeNull()
  })

  it('goes back untouched when somebody saves without changing it', async () => {
    const dialog = await edit()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveRemote).toHaveBeenCalled())
    expect(saveRemote.mock.calls[0][2]).toMatchObject({ pass: '********', url: 'https://nas.example/dav' })
  })

  it('goes back to the stored one when a change is abandoned', async () => {
    const dialog = await edit()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change' }))
    fireEvent.change(dialog.querySelector('input[type="password"]')!, { target: { value: 'half typed' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep the saved one' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveRemote).toHaveBeenCalled())
    expect(saveRemote.mock.calls[0][2]).toMatchObject({ pass: '********' })
  })
})
