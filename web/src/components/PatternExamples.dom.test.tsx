// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { PatternExamples } from './PatternExamples'
import { I18nProvider } from '../lib/i18n'
import { PATTERN_EXAMPLES } from '../lib/patternExamples'

afterEach(cleanup)

describe('PatternExamples', () => {
  it('lists every pattern with what it matches', () => {
    render(
      <I18nProvider>
        <PatternExamples />
      </I18nProvider>,
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Examples' }))
    const shown = within(screen.getByRole('dialog'))
    for (const { pattern } of PATTERN_EXAMPLES) expect(shown.getByText(pattern)).toBeTruthy()
    expect(shown.getByText('The files directly in Photos. One * leaves out the subfolders.')).toBeTruthy()
  })

  it('leads to the rules in the manual', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    render(
      <I18nProvider>
        <PatternExamples />
      </I18nProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Examples' }))
    fireEvent.click(screen.getByRole('button', { name: 'Manual' }))
    expect(open.mock.calls[0]![0]).toBe('https://junkerderprovinz.github.io/arrowloop/jobs/files/#patterns')
  })
})
