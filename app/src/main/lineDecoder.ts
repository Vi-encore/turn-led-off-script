import { StringDecoder } from 'node:string_decoder'

/**
 * Turns a stream of stdout chunks into complete lines.
 *
 * A pipe delivers bytes in arbitrary chunks: one chunk can hold half a line,
 * or three lines and a half. A multi-byte UTF-8 character (any Ukrainian
 * letter) can even be split between two chunks, which is why we decode with
 * StringDecoder instead of chunk.toString().
 */
export class LineDecoder {
  private readonly decoder = new StringDecoder('utf8')
  private buffer = ''

  constructor(private readonly onLine: (line: string) => void) {}

  push(chunk: Buffer): void {
    this.buffer += this.decoder.write(chunk)
    let newline: number
    while ((newline = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, newline).replace(/\r$/, '')
      this.buffer = this.buffer.slice(newline + 1)
      if (line.trim() !== '') this.onLine(line)
    }
  }

  /** Call when the stream ends: a last line without a newline is still a line. */
  end(): void {
    const rest = (this.buffer + this.decoder.end()).replace(/\r$/, '')
    this.buffer = ''
    if (rest.trim() !== '') this.onLine(rest)
  }
}

/** Parse one line as JSON; invalid JSON is reported, never thrown. */
export function parseJsonLine(line: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(line) }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}
