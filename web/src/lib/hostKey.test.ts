import { describe, expect, it } from 'vitest'
import { HOST_KEYS, keyUnconfirmed, withoutStrangeKey } from './hostKey'

const saved = (values: Record<string, string>) => Object.entries(values).map(([key, value]) => ({ key, value }))

describe('a save of an SFTP target', () => {
  const home = { host: 'nas.home' }
  const pinned = { ...home, [HOST_KEYS]: 'ssh-ed25519 A' }

  it.each<[string, Record<string, string>, Record<string, string> | undefined, boolean]>([
    ['a new target', home, undefined, true],
    ['a new target with its key', pinned, undefined, false],
    ['a new target that checks against a file', { ...home, known_hosts_file: '~/.ssh/known_hosts' }, undefined, false],
    ['a target that never named a key', home, home, false],
    ['a target with the port written out', { ...pinned, port: '22' }, pinned, false],
    ['a target moved', { ...home, host: 'elsewhere' }, home, true],
    ['a target moved and confirmed', { host: 'elsewhere', [HOST_KEYS]: 'ssh-ed25519 B' }, pinned, false],
    ['a target whose key was emptied', { ...home, [HOST_KEYS]: '' }, pinned, true],
  ])('asks where it should: %s', (_name, values, before, asks) => {
    expect(keyUnconfirmed('sftp', values, before && saved(before))).toBe(asks)
  })

  it('leaves every other kind of target alone', () => {
    expect(keyUnconfirmed('ftp', home)).toBe(false)
  })
})

it('drops a confirmed key once the form names another server', () => {
  const key = { server: 'nas.home:22', fingerprint: 'SHA256:home', pin: 'ssh-ed25519 A' }
  const values = { host: 'nas.home', [HOST_KEYS]: key.pin }
  expect(withoutStrangeKey(values, key)).toBe(values)
  expect(withoutStrangeKey({ ...values, port: '2222' }, key)[HOST_KEYS]).toBe('')
  const own = { host: 'elsewhere', [HOST_KEYS]: 'ssh-ed25519 typed' }
  expect(withoutStrangeKey(own, key)).toBe(own)
})

it('drops the saved key once the target moves to another server', () => {
  const before = { host: 'nas.home', [HOST_KEYS]: 'ssh-ed25519 A' }
  expect(withoutStrangeKey({ ...before, port: '22' }, null, saved(before))[HOST_KEYS]).toBe('ssh-ed25519 A')
  expect(withoutStrangeKey({ ...before, host: 'elsewhere' }, null, saved(before))[HOST_KEYS]).toBe('')
})
