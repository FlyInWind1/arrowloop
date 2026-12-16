// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Job, OtherInstance } from '../lib/api'

const instances = vi.fn()
const runOnInstance = vi.fn()
const stopOnInstance = vi.fn()
vi.mock('../lib/api', async (original) => ({
  ...(await original<typeof import('../lib/api')>()),
  api: {
    instances: () => instances(),
    runOnInstance: (id: string, job: string) => runOnInstance(id, job),
    stopOnInstance: (id: string, job: string) => stopOnInstance(id, job),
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

beforeEach(() => {
  instances.mockReset()
  runOnInstance.mockReset()
  stopOnInstance.mockReset()
})
afterEach(cleanup)

describe('the other instances', () => {
  it('draws nothing outside a group', async () => {
    instances.mockResolvedValue([])
    const { container } = render(<OtherInstances firstHue={1} />)
    await waitFor(() => expect(instances).toHaveBeenCalled())
    expect(container.textContent).toBe('')
  })

  it('says so on the Instances page when no other instance is paired', async () => {
    instances.mockResolvedValue([])
    render(<OtherInstances firstHue={0} empty={<p>nobody here</p>} />)
    expect(await screen.findByText('nobody here')).toBeTruthy()
  })

  it('lists the jobs of another instance and starts one there', async () => {
    instances.mockResolvedValue([cellar])
    runOnInstance.mockResolvedValue({ job: 'Photos', status: 'started' })
    render(<OtherInstances firstHue={1} />)
    expect(await screen.findByText('Cellar')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Photos' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Run now' }))
    await waitFor(() => expect(runOnInstance).toHaveBeenCalledWith('c'.repeat(40), 'Photos'))
  })

  it('puts More before Run now on a job of another instance', async () => {
    instances.mockResolvedValue([cellar])
    render(<OtherInstances firstHue={1} />)
    const run = await screen.findByRole('button', { name: 'Run now' })
    const more = screen.getByRole('button', { name: 'More' })
    expect(more.compareDocumentPosition(run) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('opens a job of another instance on its own page', async () => {
    instances.mockResolvedValue([cellar])
    render(<OtherInstances firstHue={1} />)
    fireEvent.click(await screen.findByRole('link', { name: 'Photos' }))
    expect(window.location.pathname).toBe(`/instances/${'c'.repeat(40)}/jobs/Photos`)
  })

  it('stops a job that runs there', async () => {
    instances.mockResolvedValue([{ ...cellar, jobs: [{ ...photos, running: true }] }])
    stopOnInstance.mockResolvedValue({ stopped: true })
    render(<OtherInstances firstHue={1} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel the run' }))
    await waitFor(() => expect(stopOnInstance).toHaveBeenCalledWith('c'.repeat(40), 'Photos'))
  })

  it('stands each instance on an instance card with the glyph of its kind, its kind and its jobs', async () => {
    instances.mockResolvedValue([cellar, { id: 'a'.repeat(40), name: 'Laptop', deployment: 'desktop', state: 'approve' }])
    render(<OtherInstances firstHue={1} />)
    await screen.findByText('Cellar')
    const cards = document.querySelectorAll<HTMLElement>('[data-glim="InstanceCard"]')
    expect(cards).toHaveLength(2)
    const [first, second] = [...cards]
    expect(first.dataset.glimTitle).toBe('Cellar')
    expect(first.querySelector('.glim-instance-mark [data-glim="KindGlyph"][data-kind="container"] svg')).toBeTruthy()
    expect(second.querySelector('.glim-instance-mark [data-glim="KindGlyph"][data-kind="desktop"] svg')).toBeTruthy()
    expect(first.querySelector('.glim-eyebrow')?.textContent).toBe('Container')
    expect(within(first).getByRole('link', { name: 'Photos' })).toBeTruthy()
    expect(within(first).getByRole('button', { name: 'Run now' })).toBeTruthy()
    expect(second.querySelector('.glim-eyebrow')?.textContent).toBe('Desktop app')
    expect(within(second).queryByRole('link')).toBeNull()
  })

  it('names the system an instance runs on in place of its kind, and keeps the glyph of its kind', async () => {
    instances.mockResolvedValue([{ ...cellar, system: 'Unraid' }, { id: 'a'.repeat(40), name: 'Laptop', deployment: 'desktop', state: 'ok', jobs: [] }])
    render(<OtherInstances firstHue={1} />)
    await screen.findByText('Cellar')
    const [tower, laptop] = [...document.querySelectorAll<HTMLElement>('[data-glim="InstanceCard"]')]
    expect(tower.querySelector('.glim-eyebrow')?.textContent).toBe('Unraid')
    expect(tower.querySelector('.glim-instance-mark [data-glim="KindGlyph"][data-kind="container"]')).toBeTruthy()
    expect(laptop.querySelector('.glim-eyebrow')?.textContent).toBe('Desktop app')
  })

  it('names the system of an unnamed instance under its kind', async () => {
    instances.mockResolvedValue([{ ...cellar, name: '', system: 'Ubuntu 24.04' }])
    render(<OtherInstances firstHue={1} />)
    const card = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-glim="InstanceCard"]')
      if (!found) throw new Error('no card yet')
      return found
    })
    expect(card.dataset.glimTitle).toBe('Container')
    expect(card.querySelector('.glim-eyebrow')?.textContent).toBe('Ubuntu 24.04')
  })

  it('keeps the ArrowLoop logo on the card of an instance that named no kind', async () => {
    instances.mockResolvedValue([{ ...cellar, deployment: '' }])
    render(<OtherInstances firstHue={1} />)
    await screen.findByText('Cellar')
    const card = document.querySelector<HTMLElement>('[data-glim="InstanceCard"]')
    expect(card?.querySelector('.glim-instance-mark [data-glim="KindGlyph"]')).toBeNull()
    expect(card?.querySelector('.glim-instance-mark svg')).toBeTruthy()
  })

  it('says on the card whether the instance answers', async () => {
    instances.mockResolvedValue([cellar, { id: 'd'.repeat(40), name: 'Attic', deployment: 'server', state: 'away', lastSeen: 1 }])
    render(<OtherInstances firstHue={1} />)
    await screen.findByText('Cellar')
    const [here, away] = [...document.querySelectorAll<HTMLElement>('[data-glim="InstanceCard"]')]
    expect(here.querySelector('.glim-instance-badges')?.textContent).toContain('Connected')
    expect(away.querySelector('.glim-instance-badges')?.textContent).toContain('Not reachable')
  })

  it('counts the jobs of an instance and those running among its figures', async () => {
    instances.mockResolvedValue([{ ...cellar, jobs: [photos, { ...photos, name: 'Music', running: true }] }])
    render(<OtherInstances firstHue={1} />)
    await screen.findByText('Cellar')
    const figures = [...document.querySelectorAll('.glim-instance-figures > div')].map((f) => [
      f.querySelector('dt')?.textContent,
      f.querySelector('dd')?.textContent,
    ])
    expect(figures).toContainEqual(['Jobs', '2'])
    expect(figures).toContainEqual(['Running', '1'])
  })

  it('shows the address it reaches an instance at', async () => {
    instances.mockResolvedValue([{ ...cellar, address: '192.168.1.20:7878' }])
    render(<OtherInstances firstHue={1} />)
    await screen.findByText('Cellar')
    expect(document.querySelector('.glim-instance-facts')?.textContent).toBe('192.168.1.20:7878')
  })

  it('lays the cards in the grid of the other apps, each row only as tall as its tallest card', async () => {
    instances.mockResolvedValue([cellar])
    render(<OtherInstances firstHue={1} />)
    await screen.findByText('Cellar')
    const grid = screen.getByRole('region', { name: 'Other instances' })
    expect(grid.className).not.toContain('auto-rows-fr')
    expect(grid.className).toContain('grid-cols-[repeat(auto-fill,minmax(min(100%,24rem),1fr))]')
  })

  it('says why an instance shows no jobs', async () => {
    instances.mockResolvedValue([
      { id: 'a'.repeat(40), name: 'Laptop', deployment: 'desktop', state: 'approve' },
      { id: 'b'.repeat(40), name: 'Phone', deployment: 'phone', state: 'waiting' },
    ])
    render(<OtherInstances firstHue={1} />)
    expect(await screen.findByText(/waits for your approval/)).toBeTruthy()
    expect(screen.getByText(/has not approved this instance yet/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Run now' })).toBeNull()
  })
})
