// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Job, OtherInstance } from '../lib/api'

const instances = vi.fn()
const versions = vi.fn()
const connect = vi.fn()
vi.mock('../lib/api', async (original) => ({
  ...(await original<typeof import('../lib/api')>()),
  api: {
    instances: () => instances(),
    versions: () => versions(),
    connect: () => connect(),
  },
}))

import { LiveJobs } from '../lib/live'
import { Instances } from './Instances'

const job = (name: string, running = false): Job => ({
  name,
  left: '/data',
  right: 'nas:data',
  direction: 'leftToRight',
  schedule: '',
  watch: false,
  disabled: false,
  running,
  lastSuccess: null,
  recent: [],
})

const cellar: OtherInstance = { id: 'c'.repeat(40), name: 'Cellar', deployment: 'container', state: 'ok', jobs: [] }

function page(jobs: Job[] = []) {
  return render(
    <LiveJobs.Provider value={{ jobs, findings: [], conflicted: [], progress: {}, speeds: {}, moving: {}, onSaved: () => {} }}>
      <Instances />
    </LiveJobs.Provider>,
  )
}

const cards = () => [...document.querySelectorAll<HTMLElement>('[data-glim="InstanceCard"]')]

beforeEach(() => {
  instances.mockReset().mockResolvedValue([cellar])
  versions.mockReset().mockResolvedValue({ arrowloop: 'v1.9.0', rclone: 'v1.70.0', go: 'go1.25', deployment: 'desktop', system: 'Windows 11' })
  connect.mockReset().mockResolvedValue({ name: 'Study' })
})
afterEach(cleanup)

describe('the Instances page', () => {
  it('stands this instance first, with its name, its kind, its system and its version', async () => {
    page()
    await waitFor(() => expect(cards()[0]?.dataset.glimTitle).toBe('Study'))
    const [self, other] = cards()
    expect(self.querySelector('.glim-instance-badges .glim-badge--neutral')?.textContent).toBe('This instance')
    expect(self.querySelector('.glim-eyebrow')?.textContent).toBe('Desktop app · Windows 11')
    expect(self.querySelector('.glim-instance-facts')?.textContent).toBe('v1.9.0')
    expect(other.dataset.glimTitle).toBe('Cellar')
  })

  it('marks this instance with the ArrowLoop logo rather than the glyph of its kind', async () => {
    page()
    await waitFor(() => expect(cards()[0]?.dataset.glimTitle).toBe('Study'))
    const mark = cards()[0].querySelector('.glim-instance-mark')
    expect(mark?.querySelector('[data-glim="KindGlyph"]')).toBeNull()
    expect(mark?.querySelector('svg')).toBeTruthy()
  })

  it('counts the jobs of this instance and those running', async () => {
    page([job('Photos'), job('Music', true)])
    await waitFor(() => expect(cards()[0]?.dataset.glimTitle).toBe('Study'))
    const figures = [...cards()[0].querySelectorAll('.glim-instance-figures > div')].map((f) => [
      f.querySelector('dt')?.textContent,
      f.querySelector('dd')?.textContent,
    ])
    expect(figures).toEqual([
      ['Jobs', '2'],
      ['Running', '1'],
    ])
  })

  it('names an unnamed instance by its kind and still marks it as this instance', async () => {
    connect.mockResolvedValue({ name: '' })
    versions.mockResolvedValue({ arrowloop: 'v1.9.0', rclone: 'v1.70.0', go: 'go1.25', deployment: 'container', system: 'Unraid' })
    page()
    await waitFor(() => expect(cards()[0]?.dataset.glimTitle).toBe('Container'))
    expect(cards()[0].querySelector('.glim-eyebrow')?.textContent).toBe('Unraid')
    expect(cards()[0].querySelector('.glim-instance-badges')?.textContent).toBe('This instance')
  })

  it('stands this instance in the grid of the others, where every card is as tall as the tallest', async () => {
    page()
    await waitFor(() => expect(cards()).toHaveLength(2))
    const grid = screen.getByRole('region', { name: 'Instances' })
    expect(grid.classList.contains('glim-instance-grid')).toBe(true)
    expect(cards().every((card) => card.parentElement === grid)).toBe(true)
  })

  it('names the next run of this instance beside Open', async () => {
    page([{ ...job('Photos'), nextRun: '2099-03-04T18:00:00Z' }])
    await waitFor(() => expect(cards()[0]?.dataset.glimTitle).toBe('Study'))
    expect(cards()[0].querySelector('.glim-instance-acts .glim-instance-note')?.textContent).toMatch(/^Next run /)
  })

  it('says nothing beside Open while no job of this instance is scheduled', async () => {
    page([job('Photos')])
    await waitFor(() => expect(cards()[0]?.dataset.glimTitle).toBe('Study'))
    expect(cards()[0].querySelector('.glim-instance-note')).toBeNull()
  })

  it('opens the jobs of this instance from its card', async () => {
    page()
    await waitFor(() => expect(cards()[0]?.dataset.glimTitle).toBe('Study'))
    fireEvent.click(within(cards()[0]).getByRole('button', { name: 'Open' }))
    expect(window.location.pathname).toBe('/jobs')
  })

  it('shows this instance beside the note when no other instance is paired', async () => {
    instances.mockResolvedValue([])
    page()
    expect(await screen.findByText('No other instance is paired with this one yet.')).toBeTruthy()
    await waitFor(() => expect(cards()[0]?.dataset.glimTitle).toBe('Study'))
    expect(cards()).toHaveLength(1)
  })

  it('draws the note without a card, centred in the room the page leaves', async () => {
    instances.mockResolvedValue([])
    page()
    const note = await screen.findByText('No other instance is paired with this one yet.')
    const empty = note.closest('[data-glim="EmptyState"]') as HTMLElement
    expect(empty.closest('.glim-card, .glim-panel')).toBeNull()
    expect(empty.parentElement!.className).toContain('items-center')
    expect(empty.parentElement!.className).toContain('justify-center')
    expect(empty.parentElement!.className).toContain('flex-1')
  })
})
