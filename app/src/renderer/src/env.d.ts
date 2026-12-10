import type { LedApi } from '@shared/api'

declare global {
  interface Window {
    led: LedApi
  }
}
