// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, type Job, type OtherInstance } from '../lib/api'

const instances = vi.fn()
const runOnInstance = vi.fn()
const stopOnInstance = vi.fn()
const openInstance = vi.fn()
vi.mock('../lib/api', async (original) => ({
  ...(await original<typeof import('../lib/api')>()),
  api: {
    instances: () => instances(),
    runOnInstance: (id: string, job: string) => runOnInstance(id, job),
    stopOnInstance: (id: string, job: string) => stopOnInstance(id, job),
    openInstance: (id: string) => openInstance(id),
  },
}))

import { OtherInstances } from './OtherInstances'

const photos: Job = {
  name: 'Photos',
  left: '/mnt/user/photos',
  right: 'nas:photos',
  direction: 'leftToRight',
  schedule: '',
  watch: false,
  disabled: false,
  running: false,
  lastSuccess: null,
  recent: [],
}

const cellar: OtherInstance = { id: 'c'.repeat(40), name: 'Cellar', deployment: 'container', state: 'ok', jobs: [photos] }

/** The card of the instance the page belongs to, which leads the others. */
const here = <p>this one</p>

const cards = () => [...document.querySelectorAll<HTMLElement>('[data-glim="InstanceCard"]')]

async function openWindow(name = 'Cellar') {
  await screen.findByText(name)
  const card = cards().find((c) => c.dataset.glimTitle === name)!
  fireEvent.click(within(card).getByRole('button', { name: 'Open' }))
  // Inside another instance's window, a card opens the plain instance window.
  return screen.findByRole('dialog', { name: new RegExp(`^(Remote control: )?${name}$`) })
}

async function unfold(name = 'Cellar') {
  await screen.findByText(name)
  const card = cards().find((c) => c.dataset.glimTitle === name)!
  fireEvent.click(within(card).getByRole('button', { name: 'Jobs' }))
  await waitFor(() => expect(within(card).getByRole('button', { name: 'Jobs' }).getAttribute('aria-expanded')).toBe('true'))
  return card
}

beforeEach(() => {
  localStorage.clear()
  instances.mockReset()
  runOnInstance.mockReset()
  stopOnInstance.mockReset()
  openInstance.mockReset()
})
afterEach(cleanup)

const grid = () => document.querySelector<HTMLElement>('.glim-instance-grid')!
const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'index.css'), 'utf8')

describe('the other instances', () => {
  it('says so on the Instances page when no other instance is paired', async () => {
    instances.mockResolvedValue([])
    render(<OtherInstances firstHue={0} lead={here} empty={<p>nobody here</p>} />)
    expect(await screen.findByText('nobody here')).toBeTruthy()
  })

  it('stands every instance on its own in a wide window, the first other one explaining Open', async () => {
    instances.mockResolvedValue([cellar, { ...cellar, id: 'd'.repeat(40), name: 'Attic' }])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Attic')
    expect(document.querySelector('[data-glim="Card"]')).toBeNull()
    expect(grid().contains(screen.getByText('this one'))).toBe(true)
    expect(cards().map((c) => c.querySelectorAll('.glim-info-icon').length)).toEqual([1, 0])
  })

  it('gathers every instance in one card in a narrow window, whose badge names them and explains Open', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    instances.mockResolvedValue([cellar])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Cellar')
    const section = document.querySelector<HTMLElement>('[data-glim="InstanceGroup"]')!
    expect(section.contains(screen.getByText('this one'))).toBe(true)
    expect(section.contains(cards()[0])).toBe(true)
    expect(section.querySelectorAll('.glim-panel-heading .glim-info-icon')).toHaveLength(1)
    expect(section.querySelector('[data-glim="InstanceCard"] .glim-info-icon')).toBeNull()
    vi.unstubAllGlobals()
  })

  it('opens an instance from anywhere on its card in a narrow window, and a job from its own row', async () => {
    openInstance.mockResolvedValue('/remote/abc/')
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    instances.mockResolvedValue([cellar])
    render(<OtherInstances firstHue={0} lead={here} />)
    const card = await unfold()
    fireEvent.click(await within(card).findByText('Photos', { selector: 'a' }).then((job) => job.closest('li')!))
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByText('Cellar'))
    expect(await screen.findByRole('dialog')).toBeTruthy()
    vi.unstubAllGlobals()
  })

  it('keeps the jobs of an instance folded on its card and its last runs behind Open', async () => {
    instances.mockResolvedValue([cellar])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Cellar')
    const [card] = cards()
    expect(within(card).queryByRole('link')).toBeNull()
    expect(within(card).queryByRole('button', { name: 'Run now' })).toBeNull()
    expect(within(card).queryByText('Last runs')).toBeNull()
    expect(within(card).getByRole('button', { name: 'Open' })).toBeTruthy()
    expect(within(card).getByRole('button', { name: 'Jobs' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('unfolds the jobs on the card, where one can be started and opened', async () => {
    instances.mockResolvedValue([cellar])
    runOnInstance.mockResolvedValue({ job: 'Photos', status: 'started' })
    render(<OtherInstances firstHue={0} lead={here} />)
    const card = await unfold()
    expect(await within(card).findByRole('link', { name: 'Photos' })).toBeTruthy()
    fireEvent.click(within(card).getByRole('button', { name: 'Run now' }))
    await waitFor(() => expect(runOnInstance).toHaveBeenCalledWith('c'.repeat(40), 'Photos'))
  })

  it('finds the jobs of an instance unfolded again, and only of that one', async () => {
    instances.mockResolvedValue([cellar, { ...cellar, id: 'd'.repeat(40), name: 'Attic' }])
    const first = render(<OtherInstances firstHue={0} lead={here} />)
    await unfold()
    first.unmount()
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Cellar')
    expect(cards().map((c) => within(c).getByRole('button', { name: 'Jobs' }).getAttribute('aria-expanded'))).toEqual(['true', 'false'])
  })

  it('has nothing to unfold on an instance without jobs or without an answer', async () => {
    instances.mockResolvedValue([
      { ...cellar, jobs: [] },
      { id: 'a'.repeat(40), name: 'Laptop', deployment: 'desktop', state: 'away', lastSeen: 1 },
    ])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Cellar')
    expect(screen.queryByRole('button', { name: 'Jobs' })).toBeNull()
  })

  it('leaves the other cards at their own height while one is unfolded', async () => {
    instances.mockResolvedValue([cellar])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Cellar')
    const jobs = ".al-instance-jobs [aria-expanded='true']"
    expect(grid().querySelector(jobs)).toBeNull()
    await unfold()
    expect(grid().querySelector(jobs)).not.toBeNull()
    expect(css).toMatch(new RegExp(`${jobs.replace(/[.[\]]/g, '\\$&')}\\) \\{\\s*grid-auto-rows: auto;\\s*align-items: start;`))
  })

  it('opens the whole interface of an instance that answers in a window as large as the page', async () => {
    instances.mockResolvedValue([cellar])
    openInstance.mockResolvedValue(`/remote/${'c'.repeat(40)}/WINDOWKEY/`)
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    const frame = await waitFor(() => window_.querySelector('iframe')!)
    expect(frame.getAttribute('src')).toMatch(new RegExp(`^/remote/${'c'.repeat(40)}/WINDOWKEY/#`))
    expect(frame.title).toBe('Cellar')
    expect(openInstance).toHaveBeenCalledWith('c'.repeat(40))
    expect(window_.classList.contains('al-modal-full')).toBe(true)
    expect(within(window_).queryByRole('button', { name: 'Run now' })).toBeNull()
  })

  it('hands the window the look and language shown here', async () => {
    document.documentElement.setAttribute('data-theme', 'dark')
    localStorage.setItem('glim-oled', '1')
    instances.mockResolvedValue([cellar])
    openInstance.mockResolvedValue(`/remote/${'c'.repeat(40)}/WINDOWKEY/`)
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    const frame = await waitFor(() => window_.querySelector('iframe')!)
    expect(new URL(frame.src).hash).toBe('#theme=dark&lang=en&oled=1')
    document.documentElement.removeAttribute('data-theme')
  })

  it('rings the window in the accent, so it is never taken for this instance', async () => {
    instances.mockResolvedValue([cellar])
    openInstance.mockResolvedValue(`/remote/${'c'.repeat(40)}/WINDOWKEY/`)
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    expect(window_.classList.contains('ring-accent')).toBe(true)
    expect(window_.classList.contains('glim-hue')).toBe(false)
  })

  it('runs the other instance\'s page sandboxed, in an origin of its own', async () => {
    instances.mockResolvedValue([cellar])
    openInstance.mockResolvedValue(`/remote/${'c'.repeat(40)}/WINDOWKEY/`)
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    const frame = await waitFor(() => window_.querySelector('iframe')!)
    const sandbox = (frame.getAttribute('sandbox') ?? '').split(' ')
    expect(sandbox).toContain('allow-scripts')
    expect(sandbox).not.toContain('allow-same-origin')
    expect(sandbox).not.toContain('allow-top-navigation')
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer')
  })

  it('names the window Remote control and the instance in its heading, without a badge', async () => {
    instances.mockResolvedValue([cellar])
    openInstance.mockResolvedValue(`/remote/${'c'.repeat(40)}/WINDOWKEY/`)
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    const heading = within(window_).getByRole('heading')
    expect(heading.textContent).toBe('Remote control: Cellar')
    expect(heading.querySelector('.glim-badge')).toBeNull()
  })

  it('shows a phone at the size of a phone, so its interface looks as it does in the hand', async () => {
    instances.mockResolvedValue([{ ...cellar, name: 'Pocket', deployment: 'android' }])
    openInstance.mockResolvedValue(`/remote/${'c'.repeat(40)}/WINDOWKEY/`)
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow('Pocket')
    const frame = await waitFor(() => window_.querySelector('iframe')!)
    expect(frame.style.width).toBe('390px')
    expect(frame.style.maxHeight).toBe('844px')
  })

  it('makes the window of a phone only as large as the phone', async () => {
    instances.mockResolvedValue([{ ...cellar, name: 'Pocket', deployment: 'android' }])
    openInstance.mockResolvedValue(`/remote/${'c'.repeat(40)}/WINDOWKEY/`)
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow('Pocket')
    expect(window_.classList.contains('al-modal-full')).toBe(false)
    expect(window_.classList.contains('w-full')).toBe(false)
  })

  it('shows a phone in the window without a bezel of its own', async () => {
    instances.mockResolvedValue([{ ...cellar, name: 'Pocket', deployment: 'android' }])
    openInstance.mockResolvedValue(`/remote/${'c'.repeat(40)}/WINDOWKEY/`)
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow('Pocket')
    const frame = await waitFor(() => window_.querySelector('iframe')!)
    expect(frame.closest('[class*="border-["]')).toBeNull()
  })

  it('gives a server the whole window', async () => {
    instances.mockResolvedValue([cellar])
    openInstance.mockResolvedValue(`/remote/${'c'.repeat(40)}/WINDOWKEY/`)
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    const frame = await waitFor(() => window_.querySelector('iframe')!)
    expect(frame.style.width).toBe('')
  })

  it('closes the window of an instance from its heading', async () => {
    instances.mockResolvedValue([cellar])
    openInstance.mockResolvedValue(`/remote/${'c'.repeat(40)}/WINDOWKEY/`)
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    fireEvent.click(within(window_).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('says so in the window when the instance runs a release that does not open there', async () => {
    instances.mockResolvedValue([cellar])
    openInstance.mockRejectedValue(new ApiError('too old', 501, 'instanceTooOld'))
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    expect(await within(window_).findByText(/runs an older ArrowLoop/)).toBeTruthy()
    expect(window_.querySelector('iframe')).toBeNull()
  })

  it('says why an instance with a password does not open on one without', async () => {
    instances.mockResolvedValue([cellar])
    openInstance.mockRejectedValue(new ApiError('this instance has a password', 403, 'instanceNeedsSignin'))
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    expect(await within(window_).findByText(/Set a password here and it opens right here/)).toBeTruthy()
    expect(window_.querySelector('iframe')).toBeNull()
    fireEvent.click(within(window_).getByRole('button', { name: 'Set a password' }))
    expect(window.location.pathname).toBe('/settings/security')
    window.history.replaceState(null, '', '/')
  })

  it('says on the card that an instance needs a password here and leads to where one is set', async () => {
    instances.mockResolvedValue([{ ...cellar, state: 'locked', jobs: undefined }])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Cellar')
    const card = within(cards()[0])
    expect(card.getByText('Needs a password')).toBeTruthy()
    expect(card.getByText(/^This instance has a password, so it only opens on an instance that has one too/)).toBeTruthy()
    expect(card.queryByRole('button', { name: 'Open' })).toBeNull()
    expect(card.queryByRole('button', { name: 'Jobs' })).toBeNull()
    fireEvent.click(card.getByRole('button', { name: 'Set a password' }))
    expect(window.location.pathname).toBe('/settings/security')
    window.history.replaceState(null, '', '/')
  })

  it('says why the window stays empty when the instance does not answer', async () => {
    instances.mockResolvedValue([cellar])
    openInstance.mockRejectedValue(new ApiError('no route to it', 502, 'instanceAway'))
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    expect(await within(window_).findByText('It did not answer: no route to it')).toBeTruthy()
  })
})

describe('the other instances inside another instance\'s window', () => {
  const inside = `/remote/${'e'.repeat(40)}/WINDOWKEY/`
  beforeEach(() => {
    const base = document.createElement('base')
    base.href = inside
    document.head.append(base)
  })
  afterEach(() => {
    document.querySelector('base')?.remove()
    window.history.replaceState(null, '', '/')
  })

  it('lists the jobs of another instance in its window and starts one there', async () => {
    instances.mockResolvedValue([cellar])
    runOnInstance.mockResolvedValue({ job: 'Photos', status: 'started' })
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    expect(within(window_).getByRole('link', { name: 'Photos' })).toBeTruthy()
    fireEvent.click(within(window_).getByRole('button', { name: 'Run now' }))
    await waitFor(() => expect(runOnInstance).toHaveBeenCalledWith('c'.repeat(40), 'Photos'))
  })

  it('shows the last runs of another instance in its window', async () => {
    const run = { ID: 7, Job: 'Photos', Started: '2026-01-01T10:00:00Z', Finished: '2026-01-01T10:01:00Z', Copied: 3, Err: '' } as Job['recent'][number]
    instances.mockResolvedValue([{ ...cellar, jobs: [{ ...photos, recent: [run] }] }])
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    expect(within(window_).getByText('Last runs')).toBeTruthy()
    expect(within(window_.querySelector<HTMLElement>('[data-testid="instance-runs"]')!).getByText('Photos')).toBeTruthy()
  })

  it('closes the window of an instance again', async () => {
    instances.mockResolvedValue([cellar])
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    fireEvent.click(within(window_).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('puts More before Run now on a job of another instance', async () => {
    instances.mockResolvedValue([cellar])
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    const run = within(window_).getByRole('button', { name: 'Run now' })
    const more = within(window_).getByRole('button', { name: 'More' })
    expect(more.compareDocumentPosition(run) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('opens a job of another instance on its own page', async () => {
    instances.mockResolvedValue([cellar])
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    fireEvent.click(within(window_).getByRole('link', { name: 'Photos' }))
    expect(window.location.pathname).toBe(`${inside}instances/${'c'.repeat(40)}/jobs/Photos`)
  })

  it('stops a job that runs there', async () => {
    instances.mockResolvedValue([{ ...cellar, jobs: [{ ...photos, running: true }] }])
    stopOnInstance.mockResolvedValue({ stopped: true })
    render(<OtherInstances firstHue={0} lead={here} />)
    const window_ = await openWindow()
    fireEvent.click(within(window_).getByRole('button', { name: 'Cancel the run' }))
    await waitFor(() => expect(stopOnInstance).toHaveBeenCalledWith('c'.repeat(40), 'Photos'))
  })
})

describe('every instance on its card', () => {

  it('marks every instance with the ArrowLoop logo and names its kind', async () => {
    instances.mockResolvedValue([cellar, { id: 'a'.repeat(40), name: 'Laptop', deployment: 'desktop', state: 'approve' }])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Cellar')
    expect(cards()).toHaveLength(2)
    const [first, second] = cards()
    for (const card of [first, second]) {
      expect(card.querySelector('.glim-instance-mark [data-glim="KindGlyph"]')).toBeNull()
      expect(card.querySelector('.glim-instance-mark svg')).toBeTruthy()
    }
    expect(first.dataset.glimTitle).toBe('Cellar')
    expect(first.querySelector('.glim-eyebrow')?.textContent).toBe('Container')
    expect(second.querySelector('.glim-eyebrow')?.textContent).toBe('Desktop app')
  })

  it('draws the logo in one colour, which the strip under it decides', async () => {
    instances.mockResolvedValue([cellar])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Cellar')
    const mark = cards()[0].querySelector<SVGElement>('.glim-instance-mark svg')!
    expect(mark.getAttribute('style')).toBeNull()
    expect([...mark.querySelectorAll('[fill]'), mark].map((el) => el.getAttribute('fill'))).toEqual(['currentColor'])
  })

  it('names the kind of an instance and the system it runs on', async () => {
    instances.mockResolvedValue([{ ...cellar, system: 'Unraid' }, { id: 'a'.repeat(40), name: 'Laptop', deployment: 'desktop', state: 'ok', jobs: [] }])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Cellar')
    const [tower, laptop] = cards()
    expect(tower.querySelector('.glim-eyebrow')?.textContent).toBe('Container · Unraid')
    expect(laptop.querySelector('.glim-eyebrow')?.textContent).toBe('Desktop app')
  })

  it('names only the system of an unnamed instance, which goes by its kind', async () => {
    instances.mockResolvedValue([{ ...cellar, name: '', system: 'Ubuntu 24.04' }])
    render(<OtherInstances firstHue={0} lead={here} />)
    const card = await waitFor(() => {
      const found = cards()[0]
      if (!found) throw new Error('no card yet')
      return found
    })
    expect(card.dataset.glimTitle).toBe('Container')
    expect(card.querySelector('.glim-eyebrow')?.textContent).toBe('Ubuntu 24.04')
  })

  it('says on the card whether the instance answers, in green when it does and grey when it does not', async () => {
    instances.mockResolvedValue([
      cellar,
      { id: 'd'.repeat(40), name: 'Attic', deployment: 'server', state: 'away', lastSeen: 1 },
      { id: 'e'.repeat(40), name: 'Garage', deployment: 'server', state: 'error', error: 'timeout' },
    ])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Cellar')
    const state = (card: HTMLElement) => card.querySelector('.glim-instance-badges .glim-badge')
    const [answering, away, silent] = cards()
    expect(state(answering)?.textContent).toBe('Connected')
    expect(state(answering)?.classList.contains('glim-badge--ok')).toBe(true)
    for (const card of [away, silent]) {
      expect(state(card)?.textContent).toBe('Not reachable')
      expect(state(card)?.classList.contains('glim-badge--neutral')).toBe(true)
    }
  })

  it('counts the jobs of an instance and those running among its figures', async () => {
    instances.mockResolvedValue([{ ...cellar, jobs: [photos, { ...photos, name: 'Music', running: true }] }])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Cellar')
    const figures = [...document.querySelectorAll('.glim-instance-figures > div')].map((f) => [
      f.querySelector('dt')?.textContent,
      f.querySelector('dd')?.textContent,
    ])
    expect(figures).toEqual([
      ['Jobs', '2'],
      ['Running', '1'],
    ])
  })

  it('shows the address it reaches an instance at', async () => {
    instances.mockResolvedValue([{ ...cellar, address: '192.168.1.20:7878' }])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Cellar')
    expect(document.querySelector('.glim-instance-facts')?.textContent).toBe('192.168.1.20:7878')
  })

  it('shows the version an instance runs before its address', async () => {
    instances.mockResolvedValue([{ ...cellar, version: 'v3.3.7', address: '192.168.1.20:7878' }])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Cellar')
    expect(document.querySelector('.glim-instance-facts')?.textContent).toBe('v3.3.7 · 192.168.1.20:7878')
  })

  it('names the next run of an instance beside Open', async () => {
    instances.mockResolvedValue([
      { ...cellar, jobs: [{ ...photos, nextRun: '2099-03-04T18:00:00Z' }, { ...photos, name: 'Off', disabled: true, nextRun: '2099-03-01T18:00:00Z' }] },
      { id: 'a'.repeat(40), name: 'Laptop', deployment: 'desktop', state: 'ok', jobs: [photos] },
    ])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Cellar')
    const [tower, laptop] = cards()
    const note = tower.querySelector('.glim-instance-acts .glim-instance-note')?.textContent ?? ''
    expect(note).toMatch(/^Next run /)
    expect(note).toContain('04')
    expect(laptop.querySelector('.glim-instance-note')).toBeNull()
    expect(within(laptop.querySelector<HTMLElement>('.glim-instance-acts')!).getByRole('button', { name: 'Open' })).toBeTruthy()
  })

  it('says in red why an instance answers with a fault', async () => {
    instances.mockResolvedValue([{ id: 'a'.repeat(40), name: 'Laptop', deployment: 'desktop', state: 'error', error: 'no route' }])
    render(<OtherInstances firstHue={0} lead={here} />)
    await screen.findByText('Laptop')
    expect(cards()[0]!.querySelector('.glim-instance-problem')?.textContent).toContain('no route')
    expect(cards()[0]!.querySelector('.glim-instance-note')).toBeNull()
  })

  it('says why an instance shows no jobs', async () => {
    instances.mockResolvedValue([
      { id: 'a'.repeat(40), name: 'Laptop', deployment: 'desktop', state: 'approve' },
      { id: 'b'.repeat(40), name: 'Phone', deployment: 'phone', state: 'waiting' },
    ])
    render(<OtherInstances firstHue={0} lead={here} />)
    expect(await screen.findByText(/waits for your approval/)).toBeTruthy()
    expect(screen.getByText(/has not approved this instance yet/)).toBeTruthy()
    const window_ = await openWindow('Laptop')
    expect(within(window_).getByText(/waits for your approval/)).toBeTruthy()
    expect(within(window_).queryByRole('button', { name: 'Run now' })).toBeNull()
  })
})
