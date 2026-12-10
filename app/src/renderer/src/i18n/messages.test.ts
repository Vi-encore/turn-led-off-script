import { describe, expect, it } from 'vitest'
import { en } from './en'
import type { Messages } from './messages'
import { uk } from './uk'

/** Every leaf as "path → value"; functions are called with sample arguments. */
function leaves(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'string') return [[path, value]]
  if (typeof value === 'function') {
    const samples = [[1], [2, 5], [null], ['X'], [true]]
    return samples.map((args, i) => [`${path}(${i})`, String((value as (...a: unknown[]) => unknown)(...args))])
  }
  return Object.entries(value as object).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k))
}

describe('translations', () => {
  const all: [string, Messages][] = [
    ['uk', uk],
    ['en', en],
  ]

  it('have the same keys', () => {
    expect(leaves(uk).map(([p]) => p)).toEqual(leaves(en).map(([p]) => p))
  })

  it.each(all)('%s has no empty text', (_, messages) => {
    for (const [path, text] of leaves(messages)) expect(text.trim(), path).not.toBe('')
  })

  it('Ukrainian plurals for the member count', () => {
    expect([1, 2, 5, 11, 21, 22, 25].map(uk.strips.members)).toEqual([
      '1 стрічка',
      '2 стрічки',
      '5 стрічок',
      '11 стрічок',
      '21 стрічка',
      '22 стрічки',
      '25 стрічок',
    ])
  })
})
