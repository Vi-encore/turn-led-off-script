export interface SwitchProps {
  /** On, off, or `mixed` (a group with some strips on). */
  checked: boolean | 'mixed'
  /** The accessible name: what the switch turns on and off. */
  label: string
  disabled?: boolean
  /** A request is in flight: disabled and marked busy for screen readers. */
  busy?: boolean
  onToggle(): void
}

/**
 * The app's on/off switch: a button with the ARIA `switch` role, so screen
 * readers announce it as on or off. Styles: `.switch` in styles.css.
 */
export function Switch({ checked, label, disabled = false, busy, onToggle }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={busy}
      className={`switch ${checked === true ? 'switch-on' : ''} ${checked === 'mixed' ? 'switch-partial' : ''}`}
      disabled={disabled || busy}
      onClick={onToggle}
    >
      <span className="switch-knob" />
    </button>
  )
}
