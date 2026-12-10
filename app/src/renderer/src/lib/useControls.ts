import { useCallback } from 'react'
import { useI18n } from '../i18n/I18nProvider'
import { describeStatus, errorMessage } from './status'
import { useLed } from './useLed'
import { useToasts } from './useToasts'

/** What both the main window and the tray panel need to show the controls. */
export function useControls() {
  const { t } = useI18n()
  const { service, state } = useLed()
  const { toasts, show } = useToasts()
  const status = describeStatus(service, state, t)
  // Stable, so effects that depend on it (AutostartToggle) do not re-run every render.
  const onError = useCallback((e: unknown) => show(errorMessage(e, t)), [show, t])
  return {
    t,
    state,
    status,
    toasts,
    onError,
    disabled: !status.controlsEnabled,
    serviceReady: service.kind === 'ready',
  }
}
