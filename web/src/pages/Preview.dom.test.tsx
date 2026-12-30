// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Plan, Resolution, RunEvent } from '../lib/api'

/** What the run does, by the part of the row that says it. */
const due = (row: HTMLElement) =>
  Object.fromEntries(
    [...row.querySelectorAll('[data-due]')].map((line) => [
      line.closest<HTMLElement>('[data-part]')!.dataset.part,
      line.textContent,
    ]),
  )

const plan: Plan = {
  actions: [
    { path: 'report.docx', kind: 'copy', from: 'left', to: 'right', reason: { code: 'changed' } as never },
    { path: 'old.txt', kind: 'delete', to: 'right', reason: { code: 'deleted' } as never },
  ],
  dirs: [],
  skipped: [],
  passedOver: [],
  unchanged: 0,
  agreed: 0,
}
const run = vi.fn(
  (_job: string, _only?: string[], _resolve?: Record<string, Resolution>, _shown?: unknown, _flip?: string[]) =>
    Promise.resolve({ job: 'docs', status: 'started' }),
)

class ApiError extends Error {
  constructor(
    message: string,
    public failure?: { code: string },
  ) {
    super(message)
  }
}
let planned = (_signal?: AbortSignal) => Promise.resolve(plan)
let emit: (ev: RunEvent) => void = () => undefined

vi.mock('../lib/api', () => ({
  ApiError,
  api: {
    plan: (_job: string, signal?: AbortSignal) => planned(signal),
    watch: (on: (ev: RunEvent) => void) => {
      emit = on
      return () => undefined
    },
    run: (job: string, only?: string[], resolve?: Record<string, Resolution>, shown?: unknown, flip?: string[]) =>
      run(job, only, resolve, shown, flip),
  },
}))

const { Preview } = await import('./Preview')
const { Places } = await import('../lib/places')

globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
} as unknown as typeof ResizeObserver

globalThis.IntersectionObserver ??= class {
  observe() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver

afterEach(cleanup)

const rowOf = async (path: string) =>
  (await screen.findByRole('checkbox', { name: `Include ${path}` })).closest('li')!
const part = (row: HTMLElement, name: string) => row.querySelector<HTMLElement>(`[data-part="${name}"]`)!
/** The mark on the left, the way between the sides and the mark on the right. */
const lanes = (row: HTMLElement) => [
  part(row, 'left').querySelector('[data-mark]')?.textContent ?? '',
  part(row, 'way').dataset.way,
  part(row, 'right').querySelector('[data-mark]')?.textContent ?? '',
]

describe('the preview', () => {
  it('shows how far it has read while it works out the plan', async () => {
    planned = () => new Promise(() => undefined)
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      await screen.findByText(/Working out what would happen/)

      act(() => emit({ job: 'docs', phase: 'previewing', stage: 'list', side: 'left', done: 120 }))
      expect(await screen.findByText('Reading the left side')).toBeTruthy()
      expect(screen.getByText('120 found')).toBeTruthy()

      act(() => emit({ job: 'docs', phase: 'previewing', stage: 'compare', done: 30, total: 120 }))
      expect(await screen.findByText('Comparing both sides')).toBeTruthy()
      expect(screen.getByText('30 of 120 · 25%')).toBeTruthy()
      expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25')
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('gives a file its size in the units the rest of the app uses', async () => {
    planned = () =>
      Promise.resolve({
        ...plan,
        actions: [
          {
            path: 'plan.pdf',
            kind: 'copy',
            from: 'left',
            to: 'right',
            reason: { code: 'newOnSide' } as never,
            left: { path: 'plan.pdf', size: 1200000, mod: '2026-12-01T10:00:00Z' },
          },
        ],
      } as Plan)
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      expect(part(await rowOf('plan.pdf'), 'left').textContent).toContain('1.1\u00a0MB')
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('keeps to its own job and leaves the runs to the job page', async () => {
    planned = () => new Promise(() => undefined)
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      await screen.findByText(/Working out what would happen/)
      act(() => {
        emit({ job: 'photos', phase: 'previewing', stage: 'list', side: 'left', done: 5 })
        emit({ job: 'docs', phase: 'progress', stage: 'list', side: 'right', done: 7 })
      })
      expect(screen.queryByText('Reading the left side')).toBeNull()
      expect(screen.queryByText('Reading the right side')).toBeNull()
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('stops working out the plan when it is left', async () => {
    let asked: AbortSignal | undefined
    planned = (signal) => {
      asked = signal
      return new Promise(() => undefined)
    }
    try {
      const { unmount } = render(<Preview job="docs" onDone={() => undefined} />)
      await screen.findByText(/Working out what would happen/)
      expect(asked?.aborted).toBe(false)
      unmount()
      expect(asked?.aborted).toBe(true)
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('runs each ticked row as what it showed, not only by its path', async () => {
    render(<Preview job="docs" onDone={() => undefined} />)
    fireEvent.click(await screen.findByRole('button', { name: /Run 2 of 2/ }))

    await waitFor(() => expect(run).toHaveBeenCalled())
    expect(run.mock.calls[0][3]).toEqual({
      'report.docx': { kind: 'copy', from: 'left', to: 'right', versions: {} },
      'old.txt': { kind: 'delete', to: 'right', versions: {} },
    })
  })

  it('runs every file of a long plan, though it draws only the rows in reach', async () => {
    const usual = planned
    const actions = Array.from({ length: 1000 }, (_, i) => ({ ...plan.actions[0], path: `scan ${i}.pdf` }))
    planned = () => Promise.resolve({ ...plan, actions })
    run.mockClear()
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      fireEvent.click(await screen.findByRole('checkbox', { name: 'Include scan 3.pdf' }))
      expect(screen.getAllByRole('checkbox').length).toBeLessThan(200)
      fireEvent.click(screen.getByRole('button', { name: 'Run 999 of 1000' }))
      await waitFor(() => expect(run).toHaveBeenCalledOnce())
      expect(run.mock.calls[0]![1]).toEqual(actions.map((a) => a.path).filter((path) => path !== 'scan 3.pdf'))
    } finally {
      planned = usual
    }
  })

  it('holds a file called like a property of every object to its row as well', async () => {
    planned = () => Promise.resolve({ ...plan, actions: [{ ...plan.actions[0], path: '__proto__' }] })
    run.mockClear()
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      fireEvent.click(await screen.findByRole('button', { name: /Run 1 of 1/ }))
      await waitFor(() => expect(run).toHaveBeenCalled())
      expect(Object.keys(run.mock.calls[0][3] as object)).toEqual(['__proto__'])
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('says in words why it could not plan, where the engine named the failure', async () => {
    planned = () => Promise.reject(new ApiError('list FTP: 421 "Maximum login limit has been reached."', { code: 'tooManyLogins' }))
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      expect(await screen.findByText(/turned down another login/)).toBeTruthy()
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('names a folder left out for good apart from the work left for later', async () => {
    plan.passedOver = [{ path: 'Personal Vault', reason: { code: 'sealed', vars: { side: 'left' } } as never }]
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      expect(await screen.findByRole('heading', { level: 3, name: 'Left out for good' })).toBeTruthy()
      expect(screen.getByText('Personal Vault')).toBeTruthy()
      expect(screen.queryByRole('heading', { level: 3, name: 'Left for later' })).toBeNull()
    } finally {
      plan.passedOver = []
    }
  })
})

describe('the preview of a job that moves its files over', () => {
  it('names a file that leaves its side as moved, with the way it goes', async () => {
    planned = () =>
      Promise.resolve({
        ...plan,
        actions: [{ path: 'IMG_0001.jpg', kind: 'relocate', from: 'left', to: 'right', reason: { code: 'newLeft' } as never }],
      })
    try {
      render(<Preview job="camera" onDone={() => undefined} />)
      const row = await rowOf('IMG_0001.jpg')
      expect(due(row)).toEqual({ right: 'will be moved' })
      expect(part(row, 'way').dataset.way).toBe('toRight')
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })
})

describe('a conflict the job settles by itself', () => {
  const settled: Plan = {
    ...plan,
    actions: [
      {
        path: 'report.docx',
        kind: 'conflict',
        reason: { code: 'bothChanged' } as never,
        left: { path: 'report.docx', size: 5, mod: '2026-01-01T10:00:00Z' },
        right: { path: 'report.docx', size: 6, mod: '2026-01-01T11:00:00Z' },
        resolve: 'right',
      },
    ],
  }

  it('starts on the version the run would keep', async () => {
    planned = () => Promise.resolve(settled)
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      expect(await screen.findByRole('button', { name: 'Keep right', pressed: true })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Keep left', pressed: false })).toBeTruthy()
      const answers = ['Keep left', 'Keep both files', 'Keep right'].map((name) => screen.getByRole('button', { name }))
      expect(screen.getByText(/\b6 B\b/).compareDocumentPosition(answers[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(answers[0].compareDocumentPosition(answers[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(answers[1].compareDocumentPosition(answers[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('runs with the versions and the winner it showed, when nobody picked one', async () => {
    planned = () => Promise.resolve(settled)
    run.mockClear()
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      fireEvent.click(await screen.findByRole('button', { name: /Run 1 of 1/ }))
      await waitFor(() => expect(run).toHaveBeenCalled())
      expect(run.mock.calls[0][2]).toEqual({ 'report.docx': 'right' })
      const { left, right } = settled.actions[0]
      expect(run.mock.calls[0][3]).toEqual({ 'report.docx': { kind: 'conflict', versions: { left, right } } })
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('promises no trash on a job that keeps none', async () => {
    planned = () => Promise.resolve(settled)
    const job = { name: 'docs', left: '/mnt/user/Phone', right: '/mnt/user/NAS', noTrash: true }
    try {
      render(
        <Places.Provider value={{ jobs: [job], drives: [], targets: [] }}>
          <Preview job="docs" onDone={() => undefined} />
        </Places.Provider>,
      )
      const right = await screen.findByRole('button', { name: 'Keep NAS' })
      expect(within(right).getByRole('img', { name: 'The other version is deleted for good.' })).toBeTruthy()
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('explains an answer on its own button without choosing it', async () => {
    planned = () => Promise.resolve(settled)
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      const both = await screen.findByRole('button', { name: 'Keep both files' })
      fireEvent.click(within(both).getByRole('img'))
      expect(both.getAttribute('aria-pressed')).toBe('false')
      fireEvent.click(both)
      expect(both.getAttribute('aria-pressed')).toBe('true')
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('sends keeping both when somebody picks it', async () => {
    planned = () => Promise.resolve(settled)
    run.mockClear()
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      fireEvent.click(await screen.findByRole('button', { name: 'Keep both files' }))
      fireEvent.click(screen.getByRole('button', { name: /Run 1 of 1/ }))
      await waitFor(() => expect(run).toHaveBeenCalled())
      expect(run.mock.calls[0][2]).toEqual({ 'report.docx': 'both' })
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })
})

describe('the files too young to go', () => {
  it('are counted beside the unchanged files, apart from the work left for later', async () => {
    plan.young = 3
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      expect(await screen.findByText(/Not old enough yet: 3/)).toBeTruthy()
      expect(screen.queryByRole('heading', { level: 3, name: 'Left for later' })).toBeNull()
    } finally {
      delete plan.young
    }
  })
})

describe('Escape on the preview', () => {
  function open() {
    const onDone = vi.fn()
    render(
      <>
        <button type="button">Elsewhere</button>
        <Preview job="docs" onDone={onDone} />
      </>,
    )
    return onDone
  }

  it('leaves the page alone while the focus is elsewhere on it', async () => {
    const onDone = open()
    await screen.findByRole('button', { name: /Run 2 of 2/ })
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' })
    elsewhere.focus()
    fireEvent.keyDown(elsewhere, { key: 'Escape' })
    expect(onDone).not.toHaveBeenCalled()
  })

  it('closes the preview from inside it', async () => {
    const onDone = open()
    const runButton = await screen.findByRole('button', { name: /Run 2 of 2/ })
    runButton.focus()
    fireEvent.keyDown(runButton, { key: 'Escape' })
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('only closes an info bubble that is open', async () => {
    const onDone = open()
    await screen.findByRole('button', { name: /Run 2 of 2/ })
    const back = screen.getByRole('button', { name: 'Back' })
    fireEvent.focus(back)
    expect(await screen.findByRole('tooltip')).toBeTruthy()
    fireEvent.keyDown(back, { key: 'Escape' })
    expect(onDone).not.toHaveBeenCalled()
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})

describe('the sides of a plan', () => {
  const twoSides: Plan = {
    ...plan,
    actions: [
      { path: 'new.txt', kind: 'copy', from: 'right', to: 'left', reason: { code: 'newOnSide', vars: { side: 'right' }, text: '' } },
      {
        path: 'report.docx',
        kind: 'conflict',
        reason: { code: 'changedBoth', text: '' },
        left: { path: 'report.docx', size: 5, mod: '2026-01-01T10:00:00Z' },
        right: { path: 'report.docx', size: 6, mod: '2026-01-01T11:00:00Z' },
      },
    ],
  }

  it('heads the rows with the names of both sides', async () => {
    planned = () => Promise.resolve(twoSides)
    try {
      render(
        <Places.Provider value={{ jobs: [{ name: 'docs', left: '/mnt/user/Phone', right: '/mnt/user/NAS' }], drives: [], targets: [] }}>
          <Preview job="docs" onDone={() => undefined} />
        </Places.Provider>,
      )
      const heads = await screen.findByTestId('plan-sides')
      expect([...heads.children].map((c) => c.textContent)).toEqual(['Phone', 'NAS'])
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('shows every mark as a badge', async () => {
    planned = () => Promise.resolve(twoSides)
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      await rowOf('new.txt')
      const marks = [...document.querySelectorAll('[data-mark]')]
      expect(marks.length).toBeGreaterThan(2)
      for (const mark of marks) expect(mark.querySelector('.glim-badge')?.textContent).toBe(mark.textContent)
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('says on the side that gives way what an answer to a conflict does there', async () => {
    planned = () => Promise.resolve(twoSides)
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      const clash = await rowOf('report.docx')
      fireEvent.click(within(clash).getByRole('button', { name: /^Keep left/ }))
      expect(due(clash)).toEqual({ note: 'Both sides changed this file', right: 'will be updated' })
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('shows a conflict as one version on each side, the later one marked as newer', async () => {
    planned = () => Promise.resolve(twoSides)
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      const row = await rowOf('report.docx')
      expect(part(row, 'left').textContent).toContain('5\u00a0B')
      expect(part(row, 'left').textContent).not.toContain('Newer')
      expect(part(row, 'right').textContent).toContain('6\u00a0B')
      expect(part(row, 'right').textContent).toContain('Newer')
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('says of a side that holds no such file that it is not there', async () => {
    planned = () => Promise.resolve(twoSides)
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      const row = await rowOf('new.txt')
      expect(part(row, 'left').textContent).toBe('not therewill be copied')
      expect(part(row, 'right').textContent).toContain('new.txt')
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('holds a conflict, its two versions and its answers together as one group named after the file', async () => {
    planned = () => Promise.resolve(twoSides)
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      const group = await screen.findByRole('group', { name: 'Both sides changed this file: report.docx' })
      expect(within(group).getByRole('button', { name: 'Keep both files' })).toBeTruthy()
      expect(part(group, 'left').textContent).toContain('report.docx')
      expect(part(group, 'right').textContent).toContain('report.docx')
      expect(within(group).queryByText('new.txt')).toBeNull()
      expect(group.className).not.toMatch(/(^|\s)border(\s|-)/)
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })

  it('marks what happened on each side, points the way the file goes and says on the side it happens what the run does', async () => {
    planned = () => Promise.resolve(twoSides)
    try {
      render(<Preview job="docs" onDone={() => undefined} />)
      const copied = await rowOf('new.txt')
      expect(lanes(copied)).toEqual(['', 'toLeft', 'new'])
      expect(due(copied)).toEqual({ left: 'will be copied' })
      const clash = await rowOf('report.docx')
      expect(lanes(clash)).toEqual(['changed', 'conflict', 'changed'])
      expect(due(clash)).toEqual({ note: 'Both sides changed this file' })
    } finally {
      planned = () => Promise.resolve(plan)
    }
  })
})

describe('turning a row around', () => {
  const turnable: Plan = {
    ...plan,
    actions: [
      { path: 'new.txt', kind: 'copy', from: 'right', to: 'left', reason: { code: 'newOnSide', vars: { side: 'right' }, text: '' } },
      { path: 'report.docx', kind: 'copy', from: 'left', to: 'right', reason: { code: 'changedOnSide', vars: { side: 'left' }, text: '' } },
      { path: 'gone.txt', kind: 'delete', to: 'right', reason: { code: 'deletedOnSide', vars: { side: 'left' }, text: '' } },
      {
        path: 'both.txt',
        kind: 'conflict',
        reason: { code: 'changedBoth', text: '' },
        left: { path: 'both.txt', size: 5, mod: '2026-01-01T10:00:00Z' },
        right: { path: 'both.txt', size: 6, mod: '2026-01-01T11:00:00Z' },
      },
    ],
  }
  const turn = (path: string) => screen.getByRole('button', { name: `Turn ${path} around` })
  const pressed = (path: string) => turn(path).getAttribute('aria-pressed')

  function open(direction: 'both' | 'leftToRight' = 'both') {
    planned = () => Promise.resolve(turnable)
    const job = { name: 'docs', left: '/mnt/user/Phone', right: '/mnt/user/NAS', direction }
    render(
      <Places.Provider value={{ jobs: [job], drives: [], targets: [] }}>
        <Preview job="docs" onDone={() => undefined} />
      </Places.Provider>,
    )
  }
  afterEach(() => {
    planned = () => Promise.resolve(plan)
    run.mockClear()
  })

  it('offers it on every row but a conflict', async () => {
    open()
    await rowOf('new.txt')
    for (const path of ['new.txt', 'report.docx', 'gone.txt']) expect(pressed(path)).toBe('false')
    expect(screen.queryByRole('button', { name: 'Turn both.txt around' })).toBeNull()
  })

  it('is pointed out as new on the first arrow that can be pressed', async () => {
    open()
    await rowOf('new.txt')
    const marked = document.querySelectorAll('[data-new="preview-arrow"]')
    expect([...marked]).toEqual([turn('new.txt')])
    cleanup()
    open('leftToRight')
    await rowOf('new.txt')
    expect(document.querySelector('[data-new="preview-arrow"]')).toBeNull()
  })

  it('turns the arrow and says once that a new file goes to the trash', async () => {
    open()
    const row = await rowOf('new.txt')
    expect(lanes(row)).toEqual(['', 'toLeft', 'new'])
    expect(due(row)).toEqual({ left: 'will be copied' })
    fireEvent.click(turn('new.txt'))
    expect(pressed('new.txt')).toBe('true')
    expect(lanes(row)).toEqual(['', 'toRight', 'new'])
    expect(due(row)).toEqual({ right: 'goes to the trash' })
    expect(row.textContent).not.toContain('Turned around')
  })

  it('says a deleted file comes back', async () => {
    open()
    const row = await rowOf('gone.txt')
    fireEvent.click(turn('gone.txt'))
    expect(lanes(row)).toEqual(['deleted', 'toLeft', ''])
    expect(due(row)).toEqual({ left: 'will be restored' })
  })

  it('says of an unticked row that it stays as it is this time', async () => {
    open()
    const row = await rowOf('new.txt')
    fireEvent.click(within(row).getByRole('checkbox', { name: 'Include new.txt' }))
    expect(due(row)).toEqual({ note: 'stays as it is this time' })
    expect(part(row, 'way').dataset.way).toBe('none')
  })

  it('keeps the arrow of a deletion that waits, since turning it answers it as well', async () => {
    planned = () => Promise.resolve({ ...turnable, confirmDeletes: true })
    render(<Preview job="docs" onDone={() => undefined} />)
    expect(part(await rowOf('gone.txt'), 'way').dataset.way).toBe('toRight')
  })

  it('sends the turned rows with the run, still held to what they showed', async () => {
    open()
    await rowOf('new.txt')
    fireEvent.click(turn('new.txt'))
    fireEvent.click(screen.getByRole('button', { name: /Run 4 of 4/ }))
    await waitFor(() => expect(run).toHaveBeenCalled())
    expect(run.mock.calls[0][4]).toEqual(['new.txt'])
    expect((run.mock.calls[0][3] as Record<string, unknown>)['new.txt']).toMatchObject({ kind: 'copy', from: 'right', to: 'left' })
  })

  it('lets one side win on every row still switched on', async () => {
    open()
    await rowOf('new.txt')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include gone.txt' }))

    fireEvent.click(screen.getByRole('button', { name: 'Phone wins for all' }))
    expect([pressed('new.txt'), pressed('report.docx'), pressed('gone.txt')]).toEqual(['true', 'false', 'false'])

    fireEvent.click(screen.getByRole('button', { name: 'NAS wins for all' }))
    expect([pressed('new.txt'), pressed('report.docx'), pressed('gone.txt')]).toEqual(['false', 'true', 'false'])
  })

  it('keeps every button of the page in the bar at its bottom, in reach while the rows scroll', async () => {
    open()
    await rowOf('new.txt')
    const bar = screen.getByTestId('plan-actions')
    expect(bar.className).toContain('sticky')
    expect(bar.className).toContain('bottom-0')
    expect(screen.getByTestId('plan-sides').className).toContain('top-0')
    for (const name of ['Phone wins for all', 'NAS wins for all', 'Back', 'Run 4 of 4']) {
      expect(bar.contains(screen.getByRole('button', { name }))).toBe(true)
    }
    const row = await rowOf('new.txt')
    expect(bar.contains(row)).toBe(false)
    expect(row.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('is not offered on a job that only writes one way', async () => {
    open('leftToRight')
    await rowOf('new.txt')
    expect(screen.queryByRole('button', { name: 'Turn new.txt around' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Phone wins for all' })).toBeNull()
  })
})

describe('deletions to confirm', () => {
  const file = (path: string) => ({ path, size: 1, mod: '2026-01-01T10:00:00Z' })
  const asking: Plan = {
    ...plan,
    confirmDeletes: true,
    actions: [
      { path: 'new.txt', kind: 'copy', from: 'left', to: 'right', reason: { code: 'newOnSide', vars: { side: 'left' }, text: '' }, left: file('new.txt') },
      { path: 'gone.txt', kind: 'delete', to: 'right', reason: { code: 'deletedOnSide', vars: { side: 'left' }, text: '' }, right: file('gone.txt') },
    ],
    dirs: [{ path: 'emptied', kind: 'rmdir', to: 'right', reason: { code: 'dirDeletedOnSide', vars: { side: 'left' }, text: '' } }],
  }
  const tick = (path: string) => screen.getByRole('checkbox', { name: `Include ${path}` })
  const ticks = () => ['new.txt', 'gone.txt', 'emptied'].map((path) => tick(path).getAttribute('aria-checked'))
  const turnAround = () => fireEvent.click(screen.getByRole('button', { name: 'Turn gone.txt around' }))

  async function open(shown: Plan = asking) {
    planned = () => Promise.resolve(shown)
    const job = { name: 'docs', left: '/mnt/user/Phone', right: '/mnt/user/NAS', direction: 'both' }
    render(
      <Places.Provider value={{ jobs: [job], drives: [], targets: [] }}>
        <Preview job="docs" onDone={() => undefined} />
      </Places.Provider>,
    )
    await rowOf('gone.txt')
  }
  afterEach(() => {
    planned = () => Promise.resolve(plan)
    run.mockClear()
  })

  it('start unticked and stay out of the run until somebody ticks them', async () => {
    await open()
    expect(ticks()).toEqual(['true', 'false', 'false'])
    expect(screen.getByText(/a deletion only runs once you tick it/)).toBeTruthy()

    fireEvent.click(tick('gone.txt'))
    fireEvent.click(screen.getByRole('button', { name: /Run 2 of 3/ }))
    await waitFor(() => expect(run).toHaveBeenCalled())
    expect(run.mock.calls[0][1]).toEqual(['new.txt', 'gone.txt'])
  })

  it('join the run when they are turned around and wait again when turned back', async () => {
    await open()
    turnAround()
    expect(ticks()).toEqual(['true', 'true', 'false'])
    turnAround()
    expect(ticks()).toEqual(['true', 'false', 'false'])
  })

  it('come back when the side that still has them wins for all', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'NAS wins for all' }))
    expect(ticks()).toEqual(['true', 'true', 'false'])
    fireEvent.click(screen.getByRole('button', { name: 'Phone wins for all' }))
    expect(ticks()).toEqual(['true', 'false', 'false'])
  })

  it('start ticked on a job that does not ask', async () => {
    await open({ ...asking, confirmDeletes: false })
    expect(ticks()).toEqual(['true', 'true', 'true'])
    expect(screen.queryByText(/a deletion only runs once you tick it/)).toBeNull()
  })
})
