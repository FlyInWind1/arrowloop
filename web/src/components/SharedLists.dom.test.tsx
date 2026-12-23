// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { RawJob } from '../lib/api'
import { ToastProvider } from '../lib/toast'

const config = vi.fn()
const saveConfig = vi.fn()
vi.mock('../lib/api', async (original) => ({
  ...(await original<typeof import('../lib/api')>()),
  api: {
    config: () => config(),
    saveConfig: (jobs: RawJob[]) => saveConfig(jobs),
  },
}))

import { SharedListEditor } from './SharedLists'

const JOBS: RawJob[] = [
  { name: 'camera', left: '/a', right: '/b', state: 'camera.db', includeSets: ['Photos'] },
  { name: 'docs', left: '/a', right: '/c', state: 'docs.db', include: ['*.pdf'] },
]

beforeEach(() => {
  config.mockResolvedValue({ jobs: JOBS })
  saveConfig.mockImplementation((jobs: RawJob[]) => Promise.resolve({ jobs }))
})
afterEach(() => {
  cleanup()
  config.mockReset()
  saveConfig.mockReset()
})

/** The box a list stands in, found through the field holding its patterns. */
const unit = (name: string) => screen.getByRole('textbox', { name }).closest('[data-glim="SubCard"]') as HTMLElement

/** Presses a list's Delete and then the question it turns into. */
async function deleteTwice(name: string) {
  fireEvent.click(within(unit(name)).getByRole('button', { name: 'Delete' }))
  fireEvent.click(await within(unit(name)).findByRole('button', { name: 'Really delete?' }))
}

describe('a shared list in the editor', () => {
  it('stands in a box of its own with its name, its patterns and its Delete button', () => {
    render(<SharedListEditor sets={{ Photos: ['*.jpg'], junk: [] }} onChange={vi.fn()} />)
    for (const name of ['Photos', 'junk']) {
      const box = unit(name)
      expect(box).toBeTruthy()
      expect(within(box).getByText(name)).toBeTruthy()
      expect(within(box).getAllByRole('button', { name: 'Delete' })).toHaveLength(1)
    }
  })

  it('shows its Delete with the word beside the glyph', () => {
    render(<SharedListEditor sets={{ junk: [] }} onChange={vi.fn()} />)
    const button = within(unit('junk')).getByRole('button', { name: 'Delete' })
    expect(button.className).not.toMatch(/glim-btn-icon/)
    expect(button.querySelector('.glim-btn-label')?.textContent).toBe('Delete')
  })
})

describe('the patterns of a shared list', () => {
  it('say above the box what goes in and how, and show an example in an empty one', () => {
    render(<SharedListEditor sets={{ junk: [] }} onChange={vi.fn()} />)
    expect(within(unit('junk')).getByText('Files and folders, one pattern per line')).toBeTruthy()
    expect(within(unit('junk')).getByLabelText(/^\*\.tmp matches every file/)).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'junk' }).getAttribute('placeholder')).toBe('*.tmp\n**/cache/**')
  })
})

describe('starting a shared list', () => {
  it('leaves the card empty but for its button while there is no list', () => {
    render(<SharedListEditor sets={{}} onChange={vi.fn()} />)
    expect(screen.queryByRole('textbox')).toBeNull()
    const foot = document.querySelector('[data-glim="EmptyState"]')!.nextElementSibling as HTMLElement
    expect(foot.className).toBe('glim-empty-foot')
    expect(foot.parentElement!.lastElementChild).toBe(foot)
    expect(foot.parentElement!.childElementCount).toBe(2)
    expect(within(foot).getByRole('button', { name: 'New list' })).toBeTruthy()
  })

  it('keeps the button in the same corner under the lists', () => {
    render(<SharedListEditor sets={{ Photos: ['*.jpg'] }} onChange={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'New list' })
    expect(button.closest('.glim-empty-foot')).toBeTruthy()
    expect(unit('Photos').compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('asks for the name in a window and adds the list', () => {
    const onChange = vi.fn()
    render(<SharedListEditor sets={{ Photos: ['*.jpg'] }} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'New list' }))
    const asked = within(screen.getByRole('dialog', { name: 'New list' }))
    fireEvent.change(asked.getByRole('textbox', { name: 'Name for a new list' }), { target: { value: ' Videos ' } })
    fireEvent.click(asked.getByRole('button', { name: 'Add this list' }))
    expect(onChange).toHaveBeenCalledWith({ Photos: ['*.jpg'], Videos: [] })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('takes neither an empty name nor one a list already has', () => {
    render(<SharedListEditor sets={{ Photos: ['*.jpg'] }} files={{ junk: ['*.tmp'] }} onChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'New list' }))
    const asked = within(screen.getByRole('dialog', { name: 'New list' }))
    const add = asked.getByRole('button', { name: 'Add this list' }) as HTMLButtonElement
    expect(add.disabled).toBe(true)
    for (const [name, refused] of [['Photos', true], ['junk', true], ['Videos', false]] as const) {
      fireEvent.change(asked.getByRole('textbox'), { target: { value: name } })
      expect(add.disabled, name).toBe(refused)
    }
  })
})

describe('deleting a shared list', () => {
  it('asks "Really delete?" on the first press and keeps the list until the second', async () => {
    const onChange = vi.fn()
    render(<SharedListEditor sets={{ Photos: ['*.jpg'], junk: [] }} onChange={onChange} />)
    fireEvent.click(within(unit('junk')).getByRole('button', { name: 'Delete' }))
    expect(await within(unit('junk')).findByRole('button', { name: 'Really delete?' })).toBeTruthy()
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(within(unit('junk')).getByRole('button', { name: 'Really delete?' }))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ Photos: ['*.jpg'] }))
    expect(saveConfig).not.toHaveBeenCalled()
  })

  it('leaves a used list\'s patterns to its jobs and says so, without a window of its own', async () => {
    const onChange = vi.fn()
    render(
      <ToastProvider>
        <SharedListEditor sets={{ Photos: ['*.jpg'], junk: [] }} onChange={onChange} />
      </ToastProvider>,
    )
    await deleteTwice('Photos')
    await waitFor(() => expect(saveConfig).toHaveBeenCalledWith([{ ...JOBS[0], include: ['*.jpg'], includeSets: undefined }, JOBS[1]]))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ junk: [] }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByText(/Jobs that use this list: 1/)).toBeTruthy()
  })

  it('refuses an empty list a job takes all its files from', async () => {
    const onChange = vi.fn()
    config.mockResolvedValue({ jobs: [{ name: 'videos', left: '/a', right: '/v', state: 'v.db', includeSets: ['Videos'] }] })
    render(<SharedListEditor sets={{ Videos: [] }} onChange={onChange} />)
    await deleteTwice('Videos')
    expect(await screen.findByText(/the only one these jobs take files from: videos/)).toBeTruthy()
    expect(onChange).not.toHaveBeenCalled()
    expect(saveConfig).not.toHaveBeenCalled()
  })
})
