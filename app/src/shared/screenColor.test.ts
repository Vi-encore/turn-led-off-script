import { describe, expect, it } from 'vitest'
import type { Rgb } from './protocol'
import { ColorFeed, MIN_LEVEL, regionColor, smooth, stripWhite } from './screenColor'

/** The strip's white in these tests: equal numbers. */
const WHITE = stripWhite(0)
/** A one-row RGBA frame. */
const frame = (...pixels: Rgb[]) => pixels.flatMap((p) => [...p, 255])
const whole = (pixels: number[]) => regionColor(pixels, pixels.length / 4, { x: 0, y: 0, width: pixels.length / 4, height: 1 }, WHITE)
const GREY: Rgb = [128, 128, 128]
const RED: Rgb = [255, 0, 0]
const BLUE: Rgb = [0, 0, 255]

describe('regionColor', () => {
  it('is clearly red for a red object on grey', () => {
    const [r, g, b] = whole(frame(RED, GREY, GREY, GREY))
    expect(r).toBeGreaterThan(5 * g)
    expect(g).toBeLessThan(10)
    expect(b).toBeLessThan(10)
  })

  it('is the white of the strip for a grey picture', () => {
    const white = stripWhite(60)
    const color = regionColor(frame(GREY), 1, { x: 0, y: 0, width: 1, height: 1 }, white)
    color.forEach((c, i) => expect(c).toBeCloseTo(128 * white[i]))
  })

  it('gets warmer with the setting', () => {
    expect(stripWhite(0)).toEqual([1, 1, 1])
    const [some, more] = [stripWhite(40), stripWhite(80)]
    expect(more[1]).toBeLessThan(some[1])
    expect(more[2]).toBeLessThan(some[2])
    expect(more[2]).toBeLessThan(more[1])
  })

  it('does not turn a slightly cool white blue', () => {
    const [r, , b] = whole(frame([148, 150, 158]))
    expect(r / b).toBeGreaterThan(0.8)
  })

  it('is clearly warm for a room in yellowish light', () => {
    const [r, g, b] = whole(frame([200, 180, 140], [150, 132, 100]))
    expect(g / r).toBeLessThan(0.7)
    expect(b / r).toBeLessThan(0.35)
  })

  it('lets a vivid tenth of a pale picture set the color', () => {
    const pale: Rgb = [120, 125, 132]
    const [r, , b] = whole(frame(RED, ...Array<Rgb>(9).fill(pale)))
    expect(r).toBeGreaterThan(5 * b)
  })

  it('does not let a small vivid icon paint a pale scene', () => {
    const [r, g] = whole(frame(RED, ...Array<Rgb>(32).fill([120, 125, 132])))
    expect(g / r).toBeGreaterThan(0.3)
  })

  it('is dim but not off for a black picture', () => {
    whole(frame([0, 0, 0], [0, 0, 0])).forEach((c, i) => expect(c).toBeCloseTo(255 * MIN_LEVEL * WHITE[i]))
  })

  it('does not turn noise in a black picture into a vivid color', () => {
    const [r, g] = whole(frame([2, 0, 0], [2, 0, 0]))
    expect(g).toBeGreaterThan(r / 2)
  })

  it('looks only at its region', () => {
    // Two rows of two: blue on the left, red on the right.
    const pixels = frame(BLUE, RED, BLUE, RED)
    const [r, , b] = regionColor(pixels, 2, { x: 1, y: 0, width: 1, height: 2 }, WHITE)
    expect(r).toBeCloseTo(255)
    expect(b).toBeLessThan(10)
  })
})

describe('smooth', () => {
  it('gives the same result for 15 and 30 steps a second', () => {
    const after = (steps: number) => {
      let c: Rgb = BLUE
      for (let i = 0; i < steps; i++) c = smooth(c, RED, 1000 / steps, 200)
      return c
    }
    after(15).forEach((v, i) => expect(v).toBeCloseTo(after(30)[i]))
  })
})

describe('ColorFeed', () => {
  it('sends nothing before the first frame, then its color at once', () => {
    const feed = new ColorFeed(200)
    expect(feed.next(0)).toBeNull()
    feed.want(BLUE)
    expect(feed.next(33)).toEqual(BLUE)
  })

  it('fades a sudden change in less than a second', () => {
    const feed = new ColorFeed(200)
    feed.want(BLUE)
    feed.next(0)
    feed.want(RED)
    const first = feed.next(33)!
    expect(first[0]).toBeGreaterThan(0)
    expect(first[0]).toBeLessThan(100)
    let last = first
    for (let t = 66; t < 1000; t += 33) last = feed.next(t) ?? last
    expect(last[0]).toBeGreaterThan(250)
  })

  it('repeats a still color once a second, not more often', () => {
    const feed = new ColorFeed(200)
    feed.want(GREY)
    let sent = 0
    for (let t = 0; t <= 5000; t += 20) if (feed.next(t)) sent++
    expect(sent).toBe(6)
  })
})
