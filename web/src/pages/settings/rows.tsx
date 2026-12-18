import { useState, type ReactNode } from 'react'

import { FieldRow, Secret } from '../../components/Field'
import { Button } from '../../lib/glimstone/Button'
import { InfoBubble } from '../../lib/glimstone/InfoBubble'
import { useT } from '../../lib/i18n'

/**
 * Hands out rainbow positions in the order it is asked, so the selectors on a
 * page count through the palette in the order they stand.
 */
export function counter(start = 0): () => number {
  let next = start
  return () => next++
}

/** A count as typed, or null while the field holds no number yet, so emptying it to type anew changes nothing. */
export function wholeNumber(raw: string): number | null {
  const n = parseInt(raw, 10)
  return Number.isFinite(n) ? n : null
}

/**
 * One setting on a line: its name at the start, the explanation behind an (i),
 * and a short control at the end. Where the row is too narrow for both, the
 * control moves under the name and keeps the row's end. A selector here hugs
 * its segments (`hug`), as a switch or a field keeps its own width.
 */
export function SettingsRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
      {/* data-glim-label is where the settings search scrolls to. */}
      <span
        data-glim-label={label}
        className="flex min-w-0 flex-[1_1_12.5rem] items-center gap-1.5 text-body text-stone-text"
      >
        {label}
        {hint && <InfoBubble tip={hint} />}
      </span>
      <div className="inline-flex max-w-full shrink-0">{children}</div>
    </div>
  )
}

/** What the server sends in place of a secret it keeps. */
const WITHHELD = '********'

/**
 * A stored secret, shown as "Saved" with a Change button rather than as a
 * field: the server never sends it back, so a field could only show dots that
 * are not the secret. While it is being changed the saved one stays until
 * something is typed, and Keep goes back to it. An empty secret has nothing to
 * protect and is a field straight away.
 */
export function SecretRow({
  label,
  hint,
  value,
  onChange,
  placeholder,
  hidePlaceholderOnFocus,
}: {
  label: string
  hint?: string
  value: string
  onChange: (next: string) => void
  placeholder?: string
  hidePlaceholderOnFocus?: boolean
}) {
  const { t } = useT()
  const [changing, setChanging] = useState(false)
  const stored = value === WITHHELD

  if (stored && !changing) {
    return (
      <SettingsRow label={label} hint={hint}>
        <span className="flex items-center gap-3">
          <span className="text-subline text-stone-textSub">{t('notify.saved')}</span>
          <Button label={t('notify.change')} labelKey="notify.change" onClick={() => setChanging(true)} />
        </span>
      </SettingsRow>
    )
  }
  const keep = changing && (
    <Button
      label={t('notify.keep')}
      labelKey="notify.keep"
      onClick={() => {
        setChanging(false)
        onChange(WITHHELD)
      }}
    />
  )
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <div className="min-w-0 flex-[1_1_24rem]">
        <FieldRow label={label} hint={hint}>
          <Secret
            value={stored ? '' : value}
            onChange={onChange}
            placeholder={placeholder}
            hidePlaceholderOnFocus={hidePlaceholderOnFocus}
            autoComplete="off"
            label={label}
          />
        </FieldRow>
      </div>
      {keep}
    </div>
  )
}
