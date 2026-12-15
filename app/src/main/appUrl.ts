/**
 * Whether a URL is the app's own page, the only page allowed in its windows
 * and the only one whose IPC calls the main process answers.
 *
 * `appUrl` is what the windows load: the Vite dev server in development
 * (http://localhost:5173/), or the built renderer's index.html as a file://
 * URL. The query (`?view=popup&accent=...`) and the hash never matter.
 */
export function isAppUrl(url: string, appUrl: string): boolean {
  let actual: URL
  let expected: URL
  try {
    actual = new URL(url)
    expected = new URL(appUrl)
  } catch {
    return false
  }
  if (expected.protocol === 'file:') {
    // Windows paths: the drive letter and folders may differ in case, and
    // spaces may or may not be percent-encoded ("LED Strip").
    const path = (u: URL) => decodeURIComponent(u.pathname).toLowerCase()
    return actual.protocol === 'file:' && actual.host === expected.host && path(actual) === path(expected)
  }
  return actual.origin === expected.origin
}
