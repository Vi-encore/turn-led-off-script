import type { CaptureLook } from './screenSync'

/**
 * IPC between the main process and the page that captures the screen. Not in
 * api.ts: a value used by both preloads would become a shared chunk, and a
 * sandboxed preload cannot load a second file.
 */
export const CaptureChannels = {
  color: 'capture:color',
  failed: 'capture:failed',
  look: 'capture:look',
} as const

/** What the capture page gets as `window.capture`. It cannot control strips. */
export interface CaptureApi {
  color(r: number, g: number, b: number): void
  failed(reason: string): void
  onLook(listener: (look: CaptureLook) => void): void
}
