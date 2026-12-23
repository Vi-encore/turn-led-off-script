/**
 * Following the color of the screen: the settings, what the windows are told
 * about it, and the numbers behind the two modes.
 */
import type { Target } from './protocol'

/** `smooth` for video, `fast` for games. */
export const SYNC_MODES = ['smooth', 'fast'] as const
export type SyncMode = (typeof SYNC_MODES)[number]

export interface ModeNumbers {
  /** Frames asked from Windows per second. */
  captureFps: number
  /**
   * Time constant of the smoothing: after this long about 2/3 of a sudden
   * change is done, after three times as long 95%.
   */
  smoothingMs: number
}

export const MODE_NUMBERS: Record<SyncMode, ModeNumbers> = {
  smooth: { captureFps: 15, smoothingMs: 200 },
  fast: { captureFps: 30, smoothingMs: 40 },
}

/** What is remembered between launches. Whether sync was on is not, on purpose. */
export interface ScreenSyncSettings {
  mode: SyncMode
  /** The monitor the user picked; null, or one that is not there: the primary one. */
  displayId: string | null
  /** How warm the strip's white is made, 0-100; see stripWhite in screenColor.ts. */
  warmth: number
}

export const DEFAULT_SCREEN_SYNC: ScreenSyncSettings = { mode: 'smooth', displayId: null, warmth: 60 }

/** What a running capture needs to know; can change while it runs. */
export type CaptureLook = Pick<ScreenSyncSettings, 'mode' | 'warmth'>

/** One strip or one group: what can follow the screen. */
export type SyncTarget = Exclude<Target, { all: true }>

export interface MonitorInfo {
  id: string
  /** The name Windows gives, possibly empty. */
  name: string
  /** Real pixels, as in Windows' display settings. */
  width: number
  height: number
  primary: boolean
}

export interface ScreenSyncInfo {
  /** What follows the screen (or is about to); null while sync is off. */
  target: SyncTarget | null
  mode: SyncMode
  warmth: number
  monitors: MonitorInfo[]
  /** The monitor in effect; null only if Windows reports none. */
  displayId: string | null
  /** The last sync ended because the screen could not be captured; cleared by the next start. */
  captureFailed: boolean
}

export type ScreenSyncPatch = Partial<{ mode: SyncMode; displayId: string; warmth: number }>

export const isWarmth = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100
export const isSyncMode = (v: unknown): v is SyncMode => SYNC_MODES.includes(v as SyncMode)

export function sameTarget(a: Target | null | undefined, b: Target | null | undefined): boolean {
  if (!a || !b) return !a && !b
  if ('strip' in a) return 'strip' in b && a.strip.toUpperCase() === b.strip.toUpperCase()
  if ('group' in a) return 'group' in b && a.group === b.group
  return 'all' in b
}

/** The remembered monitor if it is there, otherwise the primary one. */
export function pickMonitor(monitors: readonly MonitorInfo[], displayId: string | null): MonitorInfo | null {
  return monitors.find((m) => m.id === displayId) ?? monitors.find((m) => m.primary) ?? monitors[0] ?? null
}
