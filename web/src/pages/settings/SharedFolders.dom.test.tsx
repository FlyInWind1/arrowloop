// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api, type Settings, type SharedFolder } from '../../lib/api'
import { pick } from '../../testPick'
import { Targets } from '../Targets'
import { SharedFoldersHere } from './SharedFolders'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const docs: SharedFolder = { id: 'docs1234', name: 'Documents', path: '/home/ada/Documents' }

const page = (
  <SharedFoldersHere hueIndex={0}>
    <Targets />
  </SharedFoldersHere>
)

/** An engine that keeps the shares it is sent and hands them back. Nothing else is a target yet. */
function engine(shares: SharedFolder[]) {
  vi.spyOn(api, 'settings').mockResolvedValue({ shares })
  vi.spyOn(api, 'remotes').mockResolvedValue({ remotes: [], backends: [] } as unknown as Awaited<ReturnType<typeof api.remotes>>)
  vi.spyOn(api, 'volumes').mockResolvedValue({ volumes: [], registering: false, letters: false } as unknown as Awaited<ReturnType<typeof api.volumes>>)
  return vi.spyOn(api, 'saveSettings').mockImplementation(async (s: Settings) => s)
}

const sent = (save: ReturnType<typeof engine>) => save.mock.calls.at(-1)?.[0].shares

describe('the shared folders among the targets', () => {
  it('lists every shared folder with where it is and what the others may do', async () => {
    engine([docs, { id: 'music123', name: 'Music', path: '/srv/music', write: true }])
    render(page)
    expect(await screen.findByText('Documents')).toBeTruthy()
    expect(screen.getByText('/home/ada/Documents')).toBeTruthy()
    expect(screen.getByText('Read only')).toBeTruthy()
    expect(screen.getByText('Read and write')).toBeTruthy()
  })

  it('shares a new folder for reading and writing', async () => {
    const save = engine([])
    render(page)
    fireEvent.click(await screen.findByRole('button', { name: /^Share a folder/ }))
    const form = await screen.findByRole('dialog')
    fireEvent.change(within(form).getByRole('textbox', { name: 'Name' }), { target: { value: 'Photos' } })
    fireEvent.change(within(form).getByRole('textbox', { name: 'Folder' }), { target: { value: '/home/ada/Photos' } })
    await pick(form, 'Access', 'Read and write')
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(save).toHaveBeenCalled())
    const [added] = sent(save)!
    expect(added).toMatchObject({ name: 'Photos', path: '/home/ada/Photos', write: true })
    expect(added.id).toMatch(/^[a-z0-9]{8}$/)
    expect(await screen.findByText('/home/ada/Photos')).toBeTruthy()
  })

  it('opens the share window wide, so the folder and its picker share a line with the label', async () => {
    engine([])
    render(page)
    fireEvent.click(await screen.findByRole('button', { name: /^Share a folder/ }))
    expect((await screen.findByRole('dialog')).className).toContain('max-w-3xl')
  })

  it('keeps the id of a folder it renames, so the targets on it keep working', async () => {
    const save = engine([docs])
    render(page)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const form = await screen.findByRole('dialog')
    fireEvent.change(within(form).getByRole('textbox', { name: 'Name' }), { target: { value: 'Papers' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(save).toHaveBeenCalled())
    expect(sent(save)).toEqual([{ ...docs, name: 'Papers', write: false }])
  })

  it('stops sharing a folder once that is confirmed', async () => {
    const save = engine([docs])
    render(page)
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }))
    expect(save).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Stop sharing' }))
    fireEvent.click(screen.getByRole('button', { name: /^Really / }))
    await waitFor(() => expect(sent(save)).toEqual([]))
  })
})
