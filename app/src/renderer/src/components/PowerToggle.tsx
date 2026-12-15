import type { Target } from '@shared/protocol'
import { useI18n } from '../i18n/I18nProvider'
import { useBusyAction } from '../lib/useBusyAction'
import { Switch } from './Switch'
import { SwitchCard } from './SwitchCard'

interface SwitchProps {
  /** What the switch acts on; null disables it. */
  target: Target | null
  /** `partial`: a group with some strips on; switching it turns all on. */
  power: boolean | 'partial' | null
  disabled: boolean
  label: string
  onError(error: unknown): void
}

/**
 * The power switch and what it does. Not optimistic on purpose: the switch
 * shows the strip's real state from the service. While a request is in
 * flight it is only marked busy, so after a failure it simply stays where
 * the strip really is.
 */
function usePowerSwitch({ target, power, disabled, onError }: Omit<SwitchProps, 'label'>) {
  const { busy, run } = useBusyAction(onError)
  const on = power === true
  return {
    checked: power === 'partial' ? ('mixed' as const) : on,
    busy,
    disabled: !target || disabled,
    onToggle: () => void run(() => window.led.setPower(target!, !on)),
  }
}

/** The bare switch, for a list row. */
export function PowerSwitch({ label, ...props }: SwitchProps) {
  return <Switch {...usePowerSwitch(props)} label={label} />
}

/** The power switch on its own card. */
export function PowerToggle(props: Omit<SwitchProps, 'label'>) {
  const { t } = useI18n()
  return <SwitchCard {...usePowerSwitch(props)} title={t.power} />
}
