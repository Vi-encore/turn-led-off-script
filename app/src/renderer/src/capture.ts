/**
 * The hidden page that looks at the screen. Electron gives the picture of a
 * monitor only to a page, so this one exists while screen sync is on, and
 * only then (see src/main/captureWindow.ts). The picture never leaves it:
 * what goes out is one color.
 */
import type { CaptureApi } from '@shared/captureChannels'
import { ColorFeed, regionColor, stripWhite } from '@shared/screenColor'
import { DEFAULT_SCREEN_SYNC, isSyncMode, isWarmth, MODE_NUMBERS } from '@shared/screenSync'

const { capture } = window as unknown as { capture: CaptureApi }

/** The service passes on at most 30 colors a second. */
const STEP_MS = 1000 / 30
/** More detail would not change one average color. */
const WIDTH = 64
const HEIGHT = 36

const asMode = (value: unknown) => MODE_NUMBERS[isSyncMode(value) ? value : DEFAULT_SCREEN_SYNC.mode]
const asWhite = (value: unknown) => stripWhite(isWarmth(value) ? value : DEFAULT_SCREEN_SYNC.warmth)

async function run(): Promise<void> {
  const query = new URLSearchParams(location.search)
  let mode = asMode(query.get('mode'))
  let white = asWhite(Number(query.get('warmth') ?? NaN))
  const feed = new ColorFeed(mode.smoothingMs)

  // main answers with the monitor to capture. The small size makes Windows'
  // side scale the picture down before it gets here.
  const stream = await navigator.mediaDevices.getDisplayMedia({
    audio: false,
    video: { frameRate: { max: mode.captureFps }, width: { max: 320 }, height: { max: 180 }, cursor: 'never' } as MediaTrackConstraints,
  })
  const track = stream.getVideoTracks()[0]
  track.addEventListener('ended', () => capture.failed('Windows ended the capture'))
  capture.onLook((look) => {
    white = asWhite(look.warmth)
    if (asMode(look.mode) === mode) return
    mode = asMode(look.mode)
    feed.smoothingMs = mode.smoothingMs
    void track.applyConstraints({ frameRate: { max: mode.captureFps }, width: { max: 320 }, height: { max: 180 } }).catch(() => {
      // The old rate stays; the new smoothing already works.
    })
  })

  const video = document.createElement('video')
  video.muted = true
  video.srcObject = stream
  await video.play()
  const context = new OffscreenCanvas(WIDTH, HEIGHT).getContext('2d', { willReadFrequently: true })!

  // A timer, not frame callbacks: Chromium slows those down in a hidden
  // window, and a still picture has no new frames but its color still has to
  // be repeated.
  let readAt = -Infinity
  setInterval(() => {
    const now = performance.now()
    // Half a step early is on time: timers are not exact.
    if (now - readAt >= 1000 / mode.captureFps - STEP_MS / 2) {
      readAt = now
      context.drawImage(video, 0, 0, WIDTH, HEIGHT)
      const { data } = context.getImageData(0, 0, WIDTH, HEIGHT)
      feed.want(regionColor(data, WIDTH, { x: 0, y: 0, width: WIDTH, height: HEIGHT }, white))
    }
    const color = feed.next(now)
    if (color) capture.color(...color)
  }, STEP_MS)
}

run().catch((e: unknown) => capture.failed(String(e)))
