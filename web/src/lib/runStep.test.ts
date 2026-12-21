import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { en } from './i18n.data'
import { allLocales } from './localesForTests'
import { stepKey } from './runStep'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const source = (file: string) => readFileSync(join(ROOT, file), 'utf8')

/**
 * The kinds internal/apply counts as steps, whether passed as a literal or as
 * one of its named constants.
 */
function countedKinds(): string[] {
  const code = ['internal/apply/apply.go', 'internal/apply/decide.go'].map(source).join('\n')
  const named = Object.fromEntries([...code.matchAll(/^\s+(\w+)\s*=\s*"(\w+)"$/gm)].map((m) => [m[1], m[2]]))
  const kinds = [...code.matchAll(/\b(?:t\.(?:sized|step|note)|watcher\.Did)\((\w+|"\w+")/g)].map((m) => {
    const arg = m[1]
    return arg.startsWith('"') ? arg.slice(1, -1) : named[arg]
  })
  return [...new Set(kinds.filter(Boolean))].sort()
}

describe('the line over the count of a running job', () => {
  const kinds = countedKinds()

  it('knows the steps the engine counts', () => {
    expect(kinds).toEqual(expect.arrayContaining(['conflict', 'copy', 'mkdir', 'move', 'record', 'rmdir', 'trash', 'vanished']))
  })

  it.each(kinds)('names the step %s in its own words', (kind) => {
    expect(stepKey(kind)).not.toBe('progress.working')
    expect(en[stepKey(kind)]).toBeTruthy()
  })

  it('gives every step a line of its own', () => {
    const lines = kinds.map((k) => stepKey(k))
    expect(new Set(lines).size).toBe(lines.length)
  })

  it('reads delete from an older engine as a removal', () => {
    expect(stepKey('delete')).toBe('progress.trash')
  })

  it('still says something before the first step and for a step it does not know', () => {
    expect(stepKey(undefined)).toBe('progress.working')
    expect(stepKey('')).toBe('progress.working')
    expect(stepKey('somethingNew')).toBe('progress.working')
    expect(stepKey('constructor')).toBe('progress.working')
  })

  it('calls bytes on their way a copy, whatever step finished before them', () => {
    expect(stepKey(undefined, true)).toBe('progress.copy')
    expect(stepKey('mkdir', true)).toBe('progress.copy')
    expect(stepKey('record', true)).toBe('progress.copy')
  })

  it('keeps a conflict a conflict while its winner is sent over', () => {
    expect(stepKey('conflict', true)).toBe('progress.conflict')
  })

  it('keeps a move a move while its bytes are sent over', () => {
    expect(stepKey('move', true)).toBe('progress.move')
  })

  it.each(Object.entries(allLocales))('is worded in %s for every step', (lang, table) => {
    for (const kind of [...kinds, undefined]) {
      expect(table[stepKey(kind)], `${lang} has no line for ${kind ?? 'the first event'}`).toBeTruthy()
    }
  })
})
