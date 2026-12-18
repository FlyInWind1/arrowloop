import { useId } from 'react'
import { NumberField } from '@glimstone/react/NumberField'

/**
 * A whole number with its unit inside the box, as the bandwidth field shows
 * it. Without a unit it keeps the same width, so a card's fields line up.
 */
export function UnitField({
  value,
  onChange,
  min,
  max,
  label,
  unit,
}: {
  value: number
  onChange: (next: number) => void
  min?: number
  max?: number
  label: string
  unit?: string
}) {
  const unitId = useId()
  const field = (
    <NumberField
      value={value}
      min={min}
      max={max}
      aria-label={label}
      aria-describedby={unit ? unitId : undefined}
      onChange={(e) => {
        const next = parseInt(e.currentTarget.value, 10)
        // An empty box is a number still being typed.
        if (Number.isFinite(next)) onChange(next)
      }}
      className="glim-rate-input"
    />
  )
  if (!unit) return field
  return (
    <span className="glim-rate">
      {field}
      <span id={unitId} className="glim-rate-unit">
        {unit}
      </span>
    </span>
  )
}
