import { describe, expect, it } from 'vitest'
import { LineDecoder, parseJsonLine } from './lineDecoder'

function collect() {
  const lines: string[] = []
  const decoder = new LineDecoder((l) => lines.push(l))
  return { lines, decoder }
}

describe('LineDecoder', () => {
  it('splits several lines in one chunk', () => {
    const { lines, decoder } = collect()
    decoder.push(Buffer.from('a\nb\nc\n'))
    expect(lines).toEqual(['a', 'b', 'c'])
  })

  it('joins a line split across chunks', () => {
    const { lines, decoder } = collect()
    decoder.push(Buffer.from('{"ev'))
    expect(lines).toEqual([])
    decoder.push(Buffer.from('ent": 1}\n'))
    expect(lines).toEqual(['{"event": 1}'])
  })

  it('strips CRLF and skips blank lines', () => {
    const { lines, decoder } = collect()
    decoder.push(Buffer.from('a\r\n\r\nb\n'))
    expect(lines).toEqual(['a', 'b'])
  })

  it('decodes a UTF-8 character split between chunks', () => {
    const { lines, decoder } = collect()
    const bytes = Buffer.from('Стрічка\n', 'utf8')
    decoder.push(bytes.subarray(0, 3)) // cuts the second letter in half
    decoder.push(bytes.subarray(3))
    expect(lines).toEqual(['Стрічка'])
  })

  it('emits an unterminated last line on end()', () => {
    const { lines, decoder } = collect()
    decoder.push(Buffer.from('tail'))
    decoder.end()
    expect(lines).toEqual(['tail'])
  })
})

describe('parseJsonLine', () => {
  it('parses valid JSON', () => {
    expect(parseJsonLine('{"a":1}')).toEqual({ ok: true, value: { a: 1 } })
  })

  it('reports invalid JSON instead of throwing', () => {
    const result = parseJsonLine('Traceback (most recent call last):')
    expect(result.ok).toBe(false)
  })
})
