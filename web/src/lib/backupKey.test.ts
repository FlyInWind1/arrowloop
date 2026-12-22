import { describe, expect, it } from 'vitest'

import { backupLocked } from './backupKey'

describe('a backup with a password', () => {
  it('is told apart from one with the key in the clear and from an older one', () => {
    expect(backupLocked('{"appKey": {"age": "YWdl"}, "jobs": []}')).toBe(true)
    expect(backupLocked('{"appKey": {"plain": "3f3f"}, "jobs": []}')).toBe(false)
    expect(backupLocked('{"jobs": []}')).toBe(false)
  })

  it('is told apart by its locked targets too', () => {
    expect(backupLocked('{"targets": {"age": "YWdl"}, "jobs": []}')).toBe(true)
    expect(backupLocked('{"targets": {"plain": {}}, "jobs": []}')).toBe(false)
  })

  it('is told apart when everything in it is locked', () => {
    expect(backupLocked('{"arrowloopBackup": {"salts": ["YQ=="], "mark": "bQ==", "age": "YWdl"}}')).toBe(true)
  })

  it('is never guessed from a file that is not JSON', () => {
    expect(backupLocked('***** luckyBackup *****')).toBe(false)
    expect(backupLocked('null')).toBe(false)
  })
})
