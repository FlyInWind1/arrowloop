import type { ReactNode } from 'react'

import { InfoBubble } from '../lib/glimstone/InfoBubble'

/**
 * One setting on a line, its name at the start and its control at the end.
 * `rests` says why the setting has no effect right now, under its name.
 */
export function SettingRow({ label, hint, rests, children }: { label: string; hint?: string; rests?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
      {/* Not a flex box, so a label that wraps keeps its (i) after its last word. */}
      <span data-glim-label={label} className={`min-w-0 flex-[1_1_12.5rem] text-body ${rests ? 'text-off' : 'text-stone-text'}`}>
        {label}
        {hint && (
          <span className="ms-1.5 inline-flex align-middle">
            <InfoBubble tip={hint} />
          </span>
        )}
        {rests && <span className="block text-subline text-stone-textSub">{rests}</span>}
      </span>
      <div className="flex min-w-0 max-w-full">{children}</div>
    </div>
  )
}
