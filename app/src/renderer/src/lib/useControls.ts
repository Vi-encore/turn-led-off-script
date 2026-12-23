import { useCallback, useMemo } from 'react'
import { useI18n } from '../i18n/I18nProvider'
import { describeStatus, errorMessage, type StatusView } from './status'
import { tabViews, type TabView } from './tabView'
import { useLed } from './useLed'
import { useToasts } from './useToasts'

/** What both the main window and the tray panel need to show the controls. */
export function useControls() {
  const { t } = useI18n()
  const { service, state, strips, screenSync } = useLed()
  const { toasts, show } = useToasts()
  // Recomputed only when the service state, the strips or the language change.
  const views = useMemo(() => tabViews(state, strips, t), [state, strips, t])
  // Stable, so effects that depend on it (AutostartToggle) do not re-run every render.
  const onError = useCallback((e: unknown) => show(errorMessage(e, t)), [show, t])
  const serviceReady = service.kind === 'ready'
  /** The header line for a tab, or for "no strip" when there is none. */
  const statusOf = (view: TabView | null): StatusView =>
    describeStatus(
      service,
      strips && !view ? 'none' : (view?.connection ?? null),
      t,
      view?.tab.kind === 'group' ? view : undefined,
    )
  return { t, service, state, strips, screenSync, views, toasts, onError, serviceReady, statusOf }
}
