/** Sizes and colors of the app's windows, in one place. */

/** The main window: its first size, and how small the user can make it. */
export const MAIN_WINDOW_SIZE = { width: 480, height: 680, minWidth: 420, minHeight: 520 }

/**
 * The background a window shows before its page paints, so there is no
 * white flash. Must match `--bg` in renderer/src/styles.css for each theme.
 */
export const WINDOW_BACKGROUND = { light: '#f4f4f6', dark: '#17171a' }
