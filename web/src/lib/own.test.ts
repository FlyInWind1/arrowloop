import { expect, it } from 'vitest'

import { own } from './own'

it('finds what was kept under a name and nothing every object carries', () => {
  const runs = { photos: 1, ['__proto__']: 2 }
  expect(['photos', '__proto__', 'constructor', 'toString', 'music'].map((name) => own(runs, name))).toEqual([1, 2, undefined, undefined, undefined])
})
