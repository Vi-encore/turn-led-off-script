import { useMemo, useState } from 'react'
import type { Connection, LedState } from '@shared/protocol'
import type { GroupSetting, StripSetting, StripsOp, StripsSettings } from '@shared/strips'
import { useI18n } from '../i18n/I18nProvider'
import { useBusyAction } from '../lib/useBusyAction'
import { AddStripDialog } from './AddStripDialog'
import { GroupRow } from './GroupRow'
import { InlineEdit } from './InlineEdit'
import { StripRow } from './StripRow'

interface Props {
  strips: StripsSettings | null
  state: LedState | null
  serviceReady: boolean
  onError(error: unknown): void
}

/** At most one inline form is open in the whole section. */
type Editing =
  | { kind: 'rename' | 'remove'; address: string }
  | { kind: 'rename' | 'delete'; id: string }
  | { kind: 'newGroup' }
  | null

/**
 * "My strips": every strip and group with their settings. Every change is
 * one operation for the main process, which saves it and tells the service.
 */
export function StripsSection({ strips, state, serviceReady, onError }: Props) {
  const { t } = useI18n()
  const [editing, setEditing] = useState<Editing>(null)
  const [adding, setAdding] = useState(false)
  const blink = useBusyAction<string>(onError)

  // One pass each over the service state and the strips, not one per row.
  const connections = useMemo(
    () => new Map<string, Connection>(state?.strips.map((s) => [s.address, s.connection])),
    [state],
  )
  const membersOf = useMemo(() => {
    const byGroup = new Map<string, StripSetting[]>()
    for (const s of strips?.strips ?? []) {
      if (!s.group) continue
      const list = byGroup.get(s.group)
      if (list) list.push(s)
      else byGroup.set(s.group, [s])
    }
    return byGroup
  }, [strips])

  if (!strips) return null
  const change = (op: StripsOp) => {
    setEditing(null)
    void window.led.changeStrips(op).catch(onError)
  }
  const groupName = (g: GroupSetting) => g.name || t.unnamedGroup
  const stripEditing = (address: string) =>
    editing && 'address' in editing && editing.address === address ? editing.kind : null
  const groupEditing = (id: string) => (editing && 'id' in editing && editing.id === id ? editing.kind : null)

  return (
    <section className="card">
      <span className="label">{t.strips.title}</span>
      {strips.strips.length === 0 && <p className="hint">{t.strips.empty}</p>}
      <ul className="list">
        {strips.strips.map((s) => (
          <StripRow
            key={s.address}
            strip={s}
            strips={strips}
            connection={connections.get(s.address) ?? 'connecting'}
            editing={stripEditing(s.address)}
            setEditing={(kind) => setEditing(kind && { kind, address: s.address })}
            change={change}
            groupName={groupName}
            blinking={blink.busyKey === s.address}
            canBlink={serviceReady && !blink.busy}
            onBlink={() => void blink.run(() => window.led.identify(s.address), s.address)}
          />
        ))}
      </ul>
      {strips.groups.length > 0 && (
        <ul className="list">
          {strips.groups.map((g) => (
            <GroupRow
              key={g.id}
              group={g}
              members={membersOf.get(g.id) ?? []}
              name={groupName(g)}
              editing={groupEditing(g.id)}
              setEditing={(kind) => setEditing(kind && { kind, id: g.id })}
              change={change}
            />
          ))}
        </ul>
      )}

      {editing?.kind === 'newGroup' ? (
        <InlineEdit
          initial=""
          label={t.strips.groupName}
          placeholder={t.strips.groupName}
          saveLabel={t.strips.create}
          onSave={(value) => value.trim() && change({ op: 'createGroup', name: value })}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div className="row-wrap">
          <button type="button" className="button" disabled={!serviceReady} onClick={() => setAdding(true)}>
            {t.strips.add}
          </button>
          <button type="button" className="button" onClick={() => setEditing({ kind: 'newGroup' })}>
            {t.strips.newGroup}
          </button>
        </div>
      )}

      {adding && <AddStripDialog strips={strips} onClose={() => setAdding(false)} onError={onError} />}
    </section>
  )
}
