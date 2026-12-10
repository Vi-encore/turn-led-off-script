import type { ErrorInfo } from './protocol'

/**
 * How results cross the IPC boundary. Electron serializes a thrown Error
 * into a plain message string ("Error invoking remote method ..."), losing
 * our error `code`. So handlers never throw: they return this envelope, and
 * the preload turns a failure back into an Error with `code`.
 */
export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: ErrorInfo }
