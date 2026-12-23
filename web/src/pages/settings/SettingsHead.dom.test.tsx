// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { SettingsHead } from './SettingsHead'

const extras = { dashboard: true, targets: false, instances: false, anomalies: true }
const counts = { running: 1, conflicts: 2, trash: 7, findings: 0 }

afterEach(cleanup)

it('leads to the findings and the trash, with what waits in each', () => {
  render(<SettingsHead extras={extras} counts={counts} />)
  expect(screen.getAllByRole('link').map((a) => [a.getAttribute('href'), a.getAttribute('aria-label') ?? a.textContent])).toEqual([
    ['/anomalies', 'Anomalies'],
    ['/trash', 'Trash, 7'],
  ])
})
