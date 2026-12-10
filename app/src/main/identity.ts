import { join } from 'node:path'

/**
 * The app's identity, the same for the development version and the
 * installed one, so both use one settings folder and one single-instance
 * lock (the strips accept one connection each, so two copies must never run
 * together).
 *
 * Electron would name the settings folder after the app: "led-strip-app" in
 * development (package.json name), but "LED Strip" in the installed app
 * (electron-builder's productName). Pinning the folder keeps them one.
 */
export const APP_FOLDER = 'led-strip-app'

/** Matches electron-builder's appId, so the taskbar groups the window with the Start menu shortcut. */
export const APP_USER_MODEL_ID = 'com.vi-encore.led-strip'

/** An explicit --user-data-dir (isolated test runs) wins over the pinned folder. */
export function hasUserDataDir(argv: readonly string[]): boolean {
  return argv.some((a) => a === '--user-data-dir' || a.startsWith('--user-data-dir='))
}

/** The settings folder to pin, or null to keep the one given on the command line. */
export function pinnedUserData(appDataDir: string, argv: readonly string[]): string | null {
  return hasUserDataDir(argv) ? null : join(appDataDir, APP_FOLDER)
}
