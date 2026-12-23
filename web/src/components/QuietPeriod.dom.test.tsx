// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DurationField } from './QuietPeriod'

afterEach(cleanup)

const written = vi.fn()

function Field({ start, empty = '' }: { start: string; empty?: string }) {
  const [value, setValue] = useState(start)
  return (
    <DurationField
      value={value || empty}
      onChange={(next) => {
        written(next)
        setValue(next)
      }}
      label="Wait"
      unitLabel="Unit"
    />
  )
}

const amount = () => screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Wait' })
const unit = () => screen.getByRole('combobox', { name: /Unit/ }).textContent
const type = (value: string) => fireEvent.change(amount(), { target: { value } })

describe('a duration with its unit inside the field', () => {
  it('keeps the unit while the number is typed anew', () => {
    render(<Field start="5m" />)
    type('')
    expect(unit()).toContain('minutes')
    type('10')
    expect(written).toHaveBeenLastCalledWith('10m')
  })

  it('keeps the unit where an empty value stands for a duration of its own', () => {
    render(<Field start="5h" empty="1m" />)
    type('')
    expect(unit()).toContain('hours')
    type('2')
    expect(written).toHaveBeenLastCalledWith('2h')
  })

  it('takes the unit before the number', async () => {
    render(<Field start="" />)
    fireEvent.click(screen.getByRole('combobox', { name: /Unit/ }))
    fireEvent.click(await screen.findByRole('option', { name: 'minutes', hidden: true }))
    await waitFor(() => expect(unit()).toContain('minutes'))
    type('5')
    expect(written).toHaveBeenLastCalledWith('5m')
  })

  it('shows what holds once a cleared field is left', () => {
    render(<Field start="5h" empty="1m" />)
    fireEvent.focus(amount())
    type('')
    fireEvent.blur(amount())
    expect(amount().value).toBe('1')
    expect(unit()).toContain('minutes')
  })
})
