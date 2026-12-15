import { useEffect, useState } from 'react'
import { useI18n } from '../i18n/I18nProvider'
import { useBusyAction } from '../lib/useBusyAction'
import { SwitchCard } from './SwitchCard'

interface Props {
  onError(error: unknown): void
}

/**
 * Shows what Windows will really do at sign-in. Re-read whenever the window
 * gets focus: the user may have changed it in the tray menu or in Windows'
 * "Startup apps" settings while the window was hidden.
 */
export function AutostartToggle({ onError }: Props) {
  const { t } = useI18n()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const { busy, run } = useBusyAction(onError)

  useEffect(() => {
    const read = () => void window.led.getAutostart().then(setEnabled, onError)
    read()
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [onError])

  return (
    <SwitchCard
      title={t.autostart.title}
      hint={t.autostart.hint}
      checked={enabled === true}
      busy={busy}
      disabled={enabled === null}
      onToggle={() => void run(async () => setEnabled(await window.led.setAutostart(!enabled)))}
    />
  )
}
