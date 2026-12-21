// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Job, RunEntry } from '../lib/api'
import { Places } from '../lib/places'

const entries = vi.fn(() => Promise.resolve([] as RunEntry[]))

vi.mock('../lib/api', () => ({
  api: { runEntries: () => entries() },
}))

const { RunDetail } = await import('./RunDetail')

afterEach(cleanup)

const code = { name: 'code', left: 'V:\\', right: 'E:\\backup\\code' } as Job
const STARTED = new Date(2026, 10, 16, 20, 0, 0).toISOString()

describe('a run that met a folder it could not read', () => {
  it('names the folder, the side and that nothing in it was touched', async () => {
    entries.mockResolvedValueOnce([
      { Kind: 'skip', Side: 'left', Path: 'claude/tmp/tmphqr9i89k', Note: 'unreadable', Size: 0 },
      { Kind: 'skip', Side: 'left', Path: 'claude/tmp/tmpq0x1', Note: 'vanished', Size: 0 },
      { Kind: 'copy', Side: 'right', Path: 'notes.md', Note: '', Size: 12 },
    ])
    render(
      <Places.Provider value={{ jobs: [code], drives: [], targets: [] }}>
        <RunDetail run={7} job="code" started={STARTED} />
      </Places.Provider>,
    )

    expect(await screen.findByText('Folder could not be read in V:')).toBeTruthy()
    expect(screen.getByText('Folder disappeared in V: while being read')).toBeTruthy()
    expect(screen.getByText('claude/tmp/tmphqr9i89k')).toBeTruthy()
    expect(
      screen.getAllByText('Nothing in it was copied or deleted on either side. The next run tries again.'),
    ).toHaveLength(2)
    // The engine's code is for the interface, not for the reader.
    expect(screen.queryByText('unreadable')).toBeNull()
  })
})

describe('a run that only read both sides', () => {
  const listed: RunEntry = {
    Kind: 'list',
    Side: 'left',
    Path: '',
    Note: 'Files on the left: 2, listed in 100ms.',
    Size: 0,
    Code: 'listed',
    Vars: { side: 'left', files: '2', period: '100ms', seconds: '0.1' },
  }

  it('shows how it read them and that it found nothing to do', async () => {
    entries.mockResolvedValueOnce([
      listed,
      { Kind: 'compare', Side: '', Path: '', Note: 'Files to compare: 2.', Size: 0, Code: 'comparing', Vars: { files: '2' } },
    ])
    render(
      <Places.Provider value={{ jobs: [code], drives: [], targets: [] }}>
        <RunDetail run={7} job="code" started={STARTED} />
      </Places.Provider>,
    )

    expect(await screen.findByText('Files on the left: 2, listed in 0.1 s.')).toBeTruthy()
    expect(screen.getByText('Files to compare: 2.')).toBeTruthy()
    expect(screen.getByText('This run found nothing to do.')).toBeTruthy()
  })

  it('says nothing of the kind while it still runs', async () => {
    entries.mockResolvedValueOnce([listed])
    render(
      <Places.Provider value={{ jobs: [code], drives: [], targets: [] }}>
        <RunDetail run={-1} job="code" started={STARTED} running />
      </Places.Provider>,
    )

    expect(await screen.findByText('Files on the left: 2, listed in 0.1 s.')).toBeTruthy()
    expect(screen.queryByText('This run found nothing to do.')).toBeNull()
  })
})

describe('the line about the check after a run', () => {
  const line = (Code: string, Note: string, Vars: Record<string, string> = {}): RunEntry => ({ Kind: 'check', Side: '', Path: '', Note, Size: 0, Code, Vars })

  it('is a good sign when the sides match and a warning when they still differ', async () => {
    entries.mockResolvedValueOnce([
      line('afterCheckSame', 'Checked both sides after the run: they match.'),
      line('afterCheckDiffer', 'Checked both sides after the run: they still differ (2). The run\'s list names each file.', { count: '2' }),
    ])
    render(
      <Places.Provider value={{ jobs: [code], drives: [], targets: [] }}>
        <RunDetail run={8} job="code" started={STARTED} />
      </Places.Provider>,
    )

    expect(await screen.findByText('Checked both sides after the run: they match.')).toBeTruthy()
    const badges = screen.getAllByText('Check after the run')
    expect(badges.map((b) => b.closest('.glim-badge')?.className.match(/glim-badge--(ok|warn|neutral)/)?.[1])).toEqual(['ok', 'warn'])
  })
})

describe('the lines in a narrow window', () => {
  // jsdom applies no breakpoints, so this holds the classes: columns from sm
  // up, and under it the badge above the path and the note at full width.
  it('stack the badge over the path and the note', async () => {
    entries.mockResolvedValueOnce([
      { Kind: 'skip', Side: 'left', Path: 'claude/tmp/tmphqr9i89k', Note: 'unreadable', Size: 0 },
    ])
    render(
      <Places.Provider value={{ jobs: [code], drives: [], targets: [] }}>
        <RunDetail run={9} job="code" started={STARTED} />
      </Places.Provider>,
    )

    const line = (await screen.findByText('Folder could not be read in V:')).closest('li')!
    for (const el of [line.closest('ul')!, line]) {
      const classes = el.className.split(/\s+/)
      expect(classes).toContain('flex-col')
      expect(classes.filter((c) => c.startsWith('grid') || c.startsWith('col-span'))).toEqual([])
      expect(classes).toContain('sm:grid')
    }
  })
})

describe('the line about a file written to while it was copied', () => {
  it('is a warning, since the file waits for the next run', async () => {
    entries.mockResolvedValueOnce([
      {
        Kind: 'changing',
        Side: 'left',
        Path: 'logs/app.log',
        Note: 'The file was being written on the left while it was copied. The next run tries again.',
        Size: 0,
        Code: 'writtenWhileCopied',
        Vars: { side: 'left', runs: '1', details: '' },
      },
    ])
    render(
      <Places.Provider value={{ jobs: [code], drives: [], targets: [] }}>
        <RunDetail run={8} job="code" started={STARTED} />
      </Places.Provider>,
    )

    const badge = await screen.findByText('Written to while copied')
    expect(badge.closest('.glim-badge')?.className).toContain('glim-badge--warn')
    expect(screen.getByText('logs/app.log')).toBeTruthy()
  })
})

describe('the time of a line', () => {
  const at = (day: number, h: number, m: number, s: number) => new Date(2026, 10, day, h, m, s).toISOString()

  it('stands before the line, to the second', async () => {
    entries.mockResolvedValueOnce([{ Kind: 'copy', Side: 'right', Path: 'notes.md', Note: '', Size: 12, At: at(16, 20, 27, 4) }])
    const { container } = render(
      <Places.Provider value={{ jobs: [code], drives: [], targets: [] }}>
        <RunDetail run={7} job="code" started={at(16, 20, 27, 0)} />
      </Places.Provider>,
    )

    await screen.findByText('notes.md')
    const time = container.querySelector('li time')!
    expect(time.getAttribute('datetime')).toBe(at(16, 20, 27, 4))
    expect(time.textContent).toMatch(/27:04/)
    expect(time.compareDocumentPosition(screen.getByText('notes.md')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('carries the date once a run has gone past midnight', async () => {
    entries.mockResolvedValueOnce([
      { Kind: 'copy', Side: 'right', Path: 'a.md', Note: '', Size: 1, At: at(16, 23, 59, 55) },
      { Kind: 'copy', Side: 'right', Path: 'b.md', Note: '', Size: 1, At: at(17, 0, 0, 5) },
    ])
    const { container } = render(
      <Places.Provider value={{ jobs: [code], drives: [], targets: [] }}>
        <RunDetail run={7} job="code" started={at(16, 23, 59, 50)} />
      </Places.Provider>,
    )

    await screen.findByText('b.md')
    const times = [...container.querySelectorAll('li time')].map((t) => t.textContent)
    expect(times[0]).toMatch(/16/)
    expect(times[1]).toMatch(/17/)
  })

  it('is left out for lines an older engine kept without one', async () => {
    entries.mockResolvedValueOnce([{ Kind: 'copy', Side: 'right', Path: 'notes.md', Note: '', Size: 12 }])
    const { container } = render(
      <Places.Provider value={{ jobs: [code], drives: [], targets: [] }}>
        <RunDetail run={7} job="code" started={at(16, 20, 27, 0)} />
      </Places.Provider>,
    )

    await screen.findByText('notes.md')
    expect(container.querySelector('time')).toBeNull()
  })
})

describe('the files a running run has in transfer', () => {
  const big = { path: 'images/disk.iso', bytes: 42, size: 100, side: 'right' }

  it('stand above the finished lines with how much of each has arrived', async () => {
    entries.mockResolvedValueOnce([{ Kind: 'copy', Side: 'right', Path: 'notes.md', Note: '', Size: 12 }])
    render(
      <Places.Provider value={{ jobs: [code], drives: [], targets: [] }}>
        <RunDetail run={7} job="code" started={STARTED} running moving={[big]} />
      </Places.Provider>,
    )

    const path = await screen.findByText('images/disk.iso')
    const line = path.closest('li')!
    expect(line.textContent).toMatch(/^Copying/)
    expect(line.textContent).toContain('42%')
    expect(path.compareDocumentPosition(screen.getByText('notes.md')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('name what has arrived where the service does not say how big the file is', async () => {
    entries.mockResolvedValueOnce([])
    render(
      <Places.Provider value={{ jobs: [code], drives: [], targets: [] }}>
        <RunDetail run={7} job="code" started={STARTED} running moving={[{ ...big, bytes: 3 * 1024 * 1024, size: -1 }]} />
      </Places.Provider>,
    )

    const line = (await screen.findByText('images/disk.iso')).closest('li')!
    expect(line.textContent).toContain('MB')
    expect(line.textContent).not.toContain('%')
  })

  it('show before the run has written a line, and the run is not said to have found nothing', async () => {
    entries.mockResolvedValueOnce([])
    render(
      <Places.Provider value={{ jobs: [code], drives: [], targets: [] }}>
        <RunDetail run={7} job="code" started={STARTED} running moving={[big]} />
      </Places.Provider>,
    )

    expect(await screen.findByText('images/disk.iso')).toBeTruthy()
    expect(screen.queryByText('This run found nothing to do.')).toBeNull()
  })

  it('leave out a file once its line is written', async () => {
    entries.mockResolvedValueOnce([{ Kind: 'copy', Side: 'right', Path: 'images/disk.iso', Note: '', Size: 100 }])
    render(
      <Places.Provider value={{ jobs: [code], drives: [], targets: [] }}>
        <RunDetail run={7} job="code" started={STARTED} running moving={[big]} />
      </Places.Provider>,
    )

    await screen.findByText('images/disk.iso')
    expect(screen.getAllByText('images/disk.iso')).toHaveLength(1)
    expect(screen.queryByText('42%')).toBeNull()
  })
})
