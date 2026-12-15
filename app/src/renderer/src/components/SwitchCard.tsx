import type { ReactNode } from 'react'
import { Switch, type SwitchProps } from './Switch'

interface Props extends Omit<SwitchProps, 'label'> {
  /** The card's title, also the switch's accessible name unless `label` is given. */
  title: string
  label?: string
  hint?: ReactNode
}

/** A card with a title, an optional hint line under it, and a switch on the right. */
export function SwitchCard({ title, label, hint, ...switchProps }: Props) {
  return (
    <section className="card row">
      {hint === undefined ? (
        <span className="label">{title}</span>
      ) : (
        <div>
          <span className="label">{title}</span>
          <div className="hint">{hint}</div>
        </div>
      )}
      <Switch {...switchProps} label={label ?? title} />
    </section>
  )
}
