import { describe, expect, it } from 'vitest'

import { arrived, heardMoving, inTransfer, type Moving } from './inTransfer'

const photo = (path: string, bytes = 10, size = 100): Moving => ({ path, bytes, size, side: 'right' })

describe('the files each run has in transfer', () => {
  it('are the ones the latest frame of the run names', () => {
    const first = heardMoving({}, { job: 'Photos', phase: 'moving', moving: [photo('a.jpg')] })
    const next = heardMoving(first, { job: 'Photos', phase: 'moving', moving: [photo('b.jpg')] })
    expect(next).toEqual({ Photos: [photo('b.jpg')] })
  })

  it('are none after a frame without rows', () => {
    const was = { Photos: [photo('a.jpg')] }
    expect(heardMoving(was, { job: 'Photos', phase: 'moving' })).toEqual({ Photos: [] })
  })

  it('go when the run ends or another one starts', () => {
    const was = { Photos: [photo('a.jpg')], Music: [photo('song.flac')] }
    expect(heardMoving(was, { job: 'Photos', phase: 'finished' })).toEqual({ Music: [photo('song.flac')] })
    expect(heardMoving(was, { job: 'Music', phase: 'started' })).toEqual({ Photos: [photo('a.jpg')] })
  })

  it('stay the same object through the counts in between, so nothing is drawn again for them', () => {
    const was = { Photos: [photo('a.jpg')] }
    expect(heardMoving(was, { job: 'Photos', phase: 'progress' })).toBe(was)
    expect(heardMoving(was, { job: 'Music', phase: 'finished' })).toBe(was)
  })
})

describe('the files a running log shows in transfer', () => {
  it('leave out a file the log already names as copied, whose last frame came late', () => {
    const lines = [{ Kind: 'copy', Path: 'a.jpg' }]
    expect(inTransfer([photo('a.jpg'), photo('b.jpg')], lines).map((m) => m.path)).toEqual(['b.jpg'])
  })

  it('come in the order of their paths, since rclone lists them in none that lasts', () => {
    expect(inTransfer([photo('c.jpg'), photo('a.jpg'), photo('b.jpg')], []).map((m) => m.path)).toEqual([
      'a.jpg',
      'b.jpg',
      'c.jpg',
    ])
  })
})

describe('how much of a file in transfer has arrived', () => {
  it('is its share of the size, beside the size', () => {
    expect(arrived(photo('a.jpg', 3 * 1024 * 1024, 12 * 1024 * 1024), 'en')).toBe('25% · 12 MB')
  })

  it('is the bytes so far where the service does not say how big the file is', () => {
    expect(arrived(photo('a.jpg', 3 * 1024 * 1024, -1), 'en')).toBe('3.0 MB')
  })
})
