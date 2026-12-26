import { useId, useState, type ComponentProps, type ReactNode } from 'react'

import { rovingKeys } from '../lib/roving'

export interface JobPart {
  id: string
  label: string
  /** How the part is set, so it can be read without opening it. */
  value?: string
  glyph: ReactNode
  panel: ReactNode
}

/**
 * The parts of a job's settings as tabs over one panel. The panels of the
 * others stay in the page, hidden, so what was typed there and not yet taken
 * is still there on the way back.
 */
export function JobParts({ label, parts }: { label: string; parts: JobPart[] }) {
  const id = useId()
  const [open, setOpen] = useState(parts[0]!.id)
  return (
    <div data-new="job-parts">
      <div role="tablist" aria-label={label} className="al-parts" onKeyDown={rovingKeys}>
        {parts.map((part) => (
          <button
            key={part.id}
            type="button"
            role="tab"
            id={`${id}-tab-${part.id}`}
            aria-controls={`${id}-${part.id}`}
            aria-selected={open === part.id}
            tabIndex={open === part.id ? 0 : -1}
            onClick={() => setOpen(part.id)}
            className="al-part"
          >
            <span className="al-part-glyph" aria-hidden>
              {part.glyph}
            </span>
            <span className="min-w-0">
              <span className="block text-meta text-stone-textSub">{part.label}</span>
              {part.value && <span className="block text-body font-semibold [overflow-wrap:anywhere]">{part.value}</span>}
            </span>
          </button>
        ))}
      </div>
      {parts.map((part) => (
        <div
          key={part.id}
          role="tabpanel"
          id={`${id}-${part.id}`}
          aria-labelledby={`${id}-tab-${part.id}`}
          hidden={open !== part.id}
          className="glim-subcard al-part-panel"
        >
          {part.panel}
        </div>
      ))}
    </div>
  )
}

/** Rows of a part that belong together under a title. The panel is their ground, so they bring none. */
export function PartGroup({ title, children, ...rest }: ComponentProps<'section'> & { title: string }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-4" {...rest}>
      <h3 className="text-section font-semibold text-stone-text">{title}</h3>
      {children}
    </section>
  )
}
