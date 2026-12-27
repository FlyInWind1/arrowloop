import { attachNumberSteppers } from '@glimstone/core'
import { FieldRow as Row, type FieldRowProps } from '@glimstone/react/FieldRow'
import { Select } from '@glimstone/react/Select'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { entries } from '../lib/lines'
import { FieldRowContext, useFieldName } from '../lib/glimstone/fieldName'
import { InfoBubble } from '../lib/glimstone/InfoBubble'
import { useT } from '../lib/i18n'
import { Flag } from './Flag'
import { IconEye, IconEyeOff } from './glyphs'

/** A labelled field: the eyebrow and its info bubble above, the control below. */
export function Field({
  label,
  hint,
  end,
  plain = false,
  children,
}: {
  label: string
  hint?: string
  /** What belongs to the field, such as a button, at the end of its name's line. */
  end?: ReactNode
  /** For content that is no single control: a label around a button would rename it. */
  plain?: boolean
  children: ReactNode
}) {
  const Box = plain ? 'div' : 'label'
  return (
    <Box className="flex flex-col gap-1.5">
      <span className="glim-eyebrow flex items-center gap-1.5">
        {label}
        {hint && <InfoBubble tip={hint} />}
        {end && <span className="ms-auto">{end}</span>}
      </span>
      {children}
    </Box>
  )
}

/**
 * One setting on a line, GlimStone's FieldRow with a mark the settings search
 * scrolls to. The fields of a card take one width, and once one of them has no
 * room beside its name they all go under theirs. A list or a long text needs
 * the card's width and stays in a Field.
 */
export function FieldRow({
  label,
  hint,
  aside,
  off = false,
  rests,
  ...rest
}: Omit<FieldRowProps, 'drawn'> & {
  /** A quiet word beside the name. */
  aside?: string
  /** Draws the name as that of a control that does nothing right now. */
  off?: boolean
  /** Why the setting has no effect right now, under its name. */
  rests?: string
}) {
  const drawn = off || rests ? (
    <span className="text-off">
      {label}
      {rests && <span className="block text-subline text-stone-textSub">{rests}</span>}
    </span>
  ) : aside ? (
    <>
      {label} <small>{aside}</small>
    </>
  ) : undefined
  // The package names its own controls after the row, and this the copied ones.
  return (
    <FieldRowContext value={label}>
      <Row data-glim-label={label} label={label} drawn={drawn} hint={hint} {...rest} />
    </FieldRowContext>
  )
}

/**
 * The height every control in a row with a field shares; Field.height.test.ts
 * fails if a call site writes its own. It reads --btn-h so a field and the
 * button beside it stand equally tall.
 */
export const CONTROL_H = 'h-[var(--btn-h)]'

/**
 * GlimStone's one step up, for the control a surface exists for: the button
 * that creates a job and the direction switch. In a field row it is centred
 * against its neighbours rather than top-aligned.
 */
export const KEY_CONTROL_H = 'h-[var(--btn-h-key)]'

/** A borderless, filled text box. */
export function Text({
  value,
  onChange,
  placeholder,
  mono,
  label,
  code,
  readOnly,
  hidePlaceholderOnFocus,
  maxLength,
  problem,
}: {
  value: string
  onChange: (next: string) => void
  placeholder?: string
  /** For an address, a key or a path, which also gets a wider field in a row. */
  mono?: boolean
  readOnly?: boolean
  maxLength?: number
  /** The accessible name for a box that stands outside a Field and a FieldRow. */
  label?: string
  /** The id of the line that says why the value cannot be taken. */
  problem?: string
  /** A one-time code: a number pad on a phone, and the browser may fill in a
   *  code it received. */
  code?: boolean
  /** For a placeholder that names the field rather than suggests a value,
   *  which would only stand in the way of typing. */
  hidePlaceholderOnFocus?: boolean
}) {
  const name = useFieldName(label)
  const [focused, setFocused] = useState(false)
  return (
    <input
      type="text"
      value={value}
      placeholder={hidePlaceholderOnFocus && focused ? undefined : placeholder}
      aria-label={name}
      aria-invalid={problem ? true : undefined}
      aria-describedby={problem}
      readOnly={readOnly}
      maxLength={maxLength}
      inputMode={code ? 'numeric' : undefined}
      autoComplete={code ? 'one-time-code' : undefined}
      onChange={(e) => onChange(e.target.value)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      className={`glim-input ${CONTROL_H} ${readOnly ? 'text-stone-textMuted' : ''} ${mono ? 'glim-input--mono glim-field--wide' : ''}`}
    />
  )
}

/**
 * A calendar day, as `YYYY-MM-DD`. The browser's own date box shows and takes
 * the day in the reader's locale order while the value stays ISO.
 */
export function Day({
  value,
  onChange,
  label,
  max,
}: {
  value: string
  onChange: (next: string) => void
  label: string
  /** An upper bound, to stop a range being drawn into next year. */
  max?: string
}) {
  const name = useFieldName(label)
  return (
    <input
      type="date"
      value={value}
      max={max}
      aria-label={name}
      onChange={(e) => onChange(e.target.value)}
      className={`glim-input w-auto ${CONTROL_H}`}
    />
  )
}

/** A number, with GlimStone's steppers inside the box. */
export function NumberField({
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
  label?: string
  /** What the number counts, inside the field. */
  unit?: string
}) {
  const name = useFieldName(label)
  const box = useRef<HTMLInputElement>(null)
  const unitId = useId()
  useEffect(() => {
    if (!box.current) return
    return attachNumberSteppers(box.current)
  }, [])

  // The steppers hang off this span. React draws it, so the helper moves
  // nothing and removing the field finds the input where React put it.
  return (
    <span className="glim-num-wrap">
      <input
        ref={box}
        type="number"
        value={value}
        min={min}
        max={max}
        aria-label={name}
        aria-describedby={unit && unitId}
        onChange={(e) => {
          const next = parseInt(e.target.value, 10)
          // An empty box is a value being typed; passing NaN up would write a
          // schedule of "@every NaNh".
          if (Number.isFinite(next)) onChange(next)
        }}
        className={`glim-num-input glim-num-field glim-num ${CONTROL_H}`}
      />
      {unit && (
        <span id={unitId} className="glim-num-unit">
          {unit}
        </span>
      )}
    </span>
  )
}

/** The same, for a list with one entry per line. */
export function Lines({
  value,
  onChange,
  placeholder,
  rows = 4,
  label,
}: {
  value: string[]
  onChange: (next: string[]) => void
  placeholder?: string
  rows?: number
  /** Names the box where no label around it does. */
  label?: string
}) {
  const name = useFieldName(label)
  const [text, setText] = useState(() => value.join('\n'))
  // A line just started is blank and so not in the list yet; the text is only
  // replaced when the list changed from somewhere else.
  if (entries(text).join('\n') !== value.join('\n')) setText(value.join('\n'))
  return (
    <textarea
      value={text}
      rows={rows}
      placeholder={placeholder}
      aria-label={name}
      onChange={(e) => {
        setText(e.target.value)
        onChange(entries(e.target.value))
      }}
      className="glim-input glim-input--area glim-input--mono resize-y"
    />
  )
}

/**
 * A picker: GlimStone's select, used by every picker in the app. Its options
 * can hold a real flag, and like a native `<select>` a wheel roll over the
 * closed control steps its value.
 */
export function Choice<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T
  onChange: (next: T) => void
  /** `flag` is an ISO 3166-1 alpha-2 code, and only the language list has one. */
  options: { value: T; label: string; flag?: string; glyph?: ReactNode }[]
  label?: string
}) {
  const choices = useMemo(
    () => options.map((o) => ({ value: o.value, label: o.label, glyph: o.flag ? <Flag code={o.flag} /> : o.glyph })),
    [options],
  )
  return <Select label={label} hideLabel value={value} onChange={onChange} options={choices} />
}

/**
 * A field holding a secret, with a neutral show and hide eye inside its
 * trailing padding so it keeps the width of every other field.
 */
export function Secret({
  value,
  onChange,
  placeholder,
  autoComplete,
  label,
  hidePlaceholderOnFocus,
}: {
  value: string
  onChange: (next: string) => void
  placeholder?: string
  /** "current-password" or "new-password", so a password manager offers the
   *  right thing. */
  autoComplete?: string
  /** As for Text. */
  label?: string
  /** As for Text. */
  hidePlaceholderOnFocus?: boolean
}) {
  const name = useFieldName(label)
  const [shown, setShown] = useState(false)
  const [focused, setFocused] = useState(false)
  const { t } = useT()
  const eye = shown ? t('secret.hide') : t('secret.show')

  return (
    <div className="glim-secret">
      <input
        type={shown ? 'text' : 'password'}
        value={value}
        placeholder={hidePlaceholderOnFocus && focused ? undefined : placeholder}
        autoComplete={autoComplete}
        aria-label={name}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        className={`glim-input glim-input--mono ${CONTROL_H} pr-9 placeholder:font-sans`}
      />
      <button
        type="button"
        onClick={() => setShown((was) => !was)}
        data-tip={eye}
        aria-label={eye}
        aria-pressed={shown}
        className="glim-btn-bare absolute right-2 top-1/2 -translate-y-1/2 text-stone-textMuted transition"
      >
        {shown ? <IconEyeOff /> : <IconEye />}
      </button>
    </div>
  )
}
