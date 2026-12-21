// Reading the two versions of a conflict side by side. Data and plain
// functions only, so the phone shares them with the browser.

/** One version of a conflict as the engine sends it to compare (internal/web/conflicts.go). */
export type ComparedSide = {
  path: string
  size: number
  mod: string
  /** Told from the file's first bytes. */
  kind: 'text' | 'picture' | 'other'
  text?: string
  /** A data address an image shows as it is. */
  picture?: string
  /** A text or picture above `limit` bytes, which the engine did not read. */
  tooLarge?: boolean
  limit?: number
}

export type Comparison = { left: ComparedSide; right: ComparedSide }

export type CompareView = 'text' | 'picture' | 'details' | 'tooLarge'

/** How the two versions can be compared: line by line, as two pictures, or by their details alone. */
export function compareView({ left, right }: Comparison): CompareView {
  if (left.tooLarge || right.tooLarge) return 'tooLarge'
  if (left.text !== undefined && right.text !== undefined) return 'text'
  if (left.picture && right.picture) return 'picture'
  return 'details'
}

/** A line both versions hold, or one only the left or only the right does, numbered on each side that holds it. */
export type DiffLine = { kind: 'same' | 'left' | 'right'; left?: number; right?: number; text: string }

/**
 * Past this many differing lines the diff stops looking for the shortest way
 * from one version to the other and shows the rest as replaced, since the
 * search grows with the square of the differences.
 */
const BUDGET = 1000

function linesOf(text: string): string[] {
  if (text === '') return []
  const lines = text.split(/\r?\n/)
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

/** The lines of two texts in order, each marked as in both, only in the left or only in the right. */
export function lineDiff(left: string, right: string): DiffLine[] {
  const a = linesOf(left)
  const b = linesOf(right)
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++

  const out: DiffLine[] = []
  const same = (i: number, j: number) => out.push({ kind: 'same', left: i + 1, right: j + 1, text: a[i] ?? '' })
  for (let i = 0; i < start; i++) same(i, i)
  const middle = shortest(a.slice(start, a.length - end), b.slice(start, b.length - end))
  for (const step of middle) {
    if (step.kind === 'same') same(start + step.i, start + step.j)
    else if (step.kind === 'left') out.push({ kind: 'left', left: start + step.i + 1, text: a[start + step.i] ?? '' })
    else out.push({ kind: 'right', right: start + step.j + 1, text: b[start + step.j] ?? '' })
  }
  for (let k = end; k > 0; k--) same(a.length - k, b.length - k)
  return out
}

type Step = { kind: 'same' | 'left' | 'right'; i: number; j: number }

/**
 * Myers' shortest edit script between two lists of lines, with each changed
 * stretch's left lines before its right ones. Over BUDGET differences it gives
 * every left line and then every right line.
 */
function shortest(a: string[], b: string[]): Step[] {
  const n = a.length
  const m = b.length
  const limit = Math.min(n + m, BUDGET)
  // v[k] is the furthest x reached on diagonal k, kept per round to walk back.
  const rounds: Int32Array[] = []
  let v = new Int32Array(3)
  const at = (row: Int32Array, d: number, k: number) => row[k + d + 1] ?? 0
  for (let d = 0; d <= limit; d++) {
    const next = new Int32Array(2 * d + 3)
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && at(v, d - 1, k - 1) < at(v, d - 1, k + 1))
      let x = down ? at(v, d - 1, k + 1) : at(v, d - 1, k - 1) + 1
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) {
        x++
        y++
      }
      next[k + d + 1] = x
      if (x >= n && y >= m) {
        rounds.push(next)
        return walkBack(rounds, n, m)
      }
    }
    rounds.push(next)
    v = next
  }
  return [...a.map((_, i) => ({ kind: 'left' as const, i, j: 0 })), ...b.map((_, j) => ({ kind: 'right' as const, i: 0, j }))]
}

function walkBack(rounds: Int32Array[], n: number, m: number): Step[] {
  const steps: Step[] = []
  const at = (d: number, k: number) => (d < 0 ? 0 : (rounds[d]?.[k + d + 1] ?? 0))
  let x = n
  let y = m
  for (let d = rounds.length - 1; d >= 0; d--) {
    const k = x - y
    const down = k === -d || (k !== d && at(d - 1, k - 1) < at(d - 1, k + 1))
    const prevK = down ? k + 1 : k - 1
    const prevX = d === 0 ? 0 : at(d - 1, prevK)
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) {
      x--
      y--
      steps.push({ kind: 'same', i: x, j: y })
    }
    if (d > 0) steps.push(down ? { kind: 'right', i: x, j: prevY } : { kind: 'left', i: prevX, j: y })
    x = prevX
    y = prevY
  }
  steps.reverse()
  return leftFirst(steps)
}

/** Puts the left lines of each changed stretch before its right ones, so a changed line reads old above new. */
function leftFirst(steps: Step[]): Step[] {
  const out: Step[] = []
  let run: Step[] = []
  const flush = () => {
    out.push(...run.filter((s) => s.kind === 'left'), ...run.filter((s) => s.kind === 'right'))
    run = []
  }
  for (const s of steps) {
    if (s.kind === 'same') {
      flush()
      out.push(s)
    } else run.push(s)
  }
  flush()
  return out
}

/** A line of the diff to show, or the place where a run of equal lines is folded away. */
export type DiffRow = { kind: 'line'; line: DiffLine } | { kind: 'fold'; id: string; count: number; open: boolean }

/** The fewest hidden lines worth a fold, since a fold row takes a line of its own. */
const FOLD_LEAST = 3

/**
 * The diff as rows to show, with every run of equal lines folded but for the
 * `context` lines next to a change. A run whose id is in `open` shows its
 * lines under the fold row. Two equal texts fold nothing, so they still read
 * as a whole.
 */
export function diffRows(lines: DiffLine[], open: ReadonlySet<string>, context = 3): DiffRow[] {
  const rows: DiffRow[] = []
  const show = (list: DiffLine[]) => list.forEach((line) => rows.push({ kind: 'line', line }))
  if (lines.every((l) => l.kind === 'same')) {
    show(lines)
    return rows
  }
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line && line.kind !== 'same') {
      rows.push({ kind: 'line', line })
      i++
      continue
    }
    let j = i
    while (lines[j]?.kind === 'same') j++
    const run = lines.slice(i, j)
    const head = i === 0 ? 0 : context
    const tail = j === lines.length ? 0 : context
    if (run.length - head - tail < FOLD_LEAST) show(run)
    else {
      const id = `${i}`
      const shown = open.has(id)
      show(run.slice(0, head))
      rows.push({ kind: 'fold', id, count: run.length - head - tail, open: shown })
      if (shown) show(run.slice(head, run.length - tail))
      show(run.slice(run.length - tail))
    }
    i = j
  }
  return rows
}
