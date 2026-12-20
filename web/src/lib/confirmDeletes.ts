// Deletions a job leaves until somebody ticks them, shared by the browser's
// preview and the phone's.

type Row = { path: string; kind: string; left?: unknown; right?: unknown }

/** The rows that only run once they are ticked, by path. A deletion with no file on either side just drops a record. */
export function toConfirm(plan: { confirmDeletes?: boolean; actions: Row[]; dirs?: Row[] }): Set<string> {
  if (!plan.confirmDeletes) return new Set()
  const gone = plan.actions.filter((a) => a.kind === 'delete' && (a.left || a.right))
  const folders = (plan.dirs ?? []).filter((d) => d.kind === 'rmdir')
  return new Set([...gone, ...folders].map((a) => a.path))
}

/**
 * The rows left out once the turned ones went from `was` to `now`. Turning a
 * waiting deletion around answers it, so the row joins the run, and turning it
 * back lets it wait again.
 */
export function leftOut(waiting: Set<string>, was: Set<string>, now: Set<string>, off: Set<string>): Set<string> {
  const next = new Set(off)
  for (const path of waiting) {
    if (was.has(path) === now.has(path)) continue
    if (now.has(path)) next.delete(path)
    else next.add(path)
  }
  return next
}

/** The rows "this side wins for all" passes over: those left out, except a deletion that still waits for its answer. */
export function passedBy(waiting: Set<string>, off: Set<string>): Set<string> {
  return new Set([...off].filter((path) => !waiting.has(path)))
}
