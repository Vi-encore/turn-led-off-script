import type { Connection } from '@shared/protocol'
import { findGroup, stripName, type GroupSetting, type StripSetting, type StripsOp, type StripsSettings } from '@shared/strips'
import { useI18n } from '../i18n/I18nProvider'
import { connectionTone } from '../lib/status'
import { Confirm } from './Confirm'
import { FlagBoxes } from './FlagBoxes'
import { InlineEdit } from './InlineEdit'
import { Switch } from './Switch'

interface Props {
  strip: StripSetting
  strips: StripsSettings
  connection: Connection
  /** Which inline form this row shows, if any. */
  editing: 'rename' | 'remove' | null
  setEditing(kind: 'rename' | 'remove' | null): void
  change(op: StripsOp): void
  groupName(group: GroupSetting): string
  /** This strip is blinking now; `canBlink`: the Blink button is usable. */
  blinking: boolean
  canBlink: boolean
  onBlink(): void
}

/** One strip in "My strips": status, connection switch, group, actions, checkboxes. */
export function StripRow({ strip: s, strips, connection, editing, setEditing, change, groupName, blinking, canBlink, onBlink }: Props) {
  const { t } = useI18n()
  const name = stripName(strips, s.address, t.stripN)
  const group = findGroup(strips.groups, s.group)
  return (
    <li className="strip-row">
      <div className="row">
        <span className={`dot dot-${connectionTone(connection)}`} aria-hidden="true" />
        <div className="grow">
          <div>{name}</div>
          <div className="hint">
            {t.connection[connection]} · <span className="mono">{s.address}</span>
          </div>
        </div>
        <Switch
          checked={s.connected}
          label={t.strips.connectionOf(name)}
          onToggle={() => change({ op: 'setStripConnected', address: s.address, connected: !s.connected })}
        />
      </div>

      {editing === 'rename' ? (
        <InlineEdit
          initial={s.name}
          label={t.strips.renameOf(name)}
          placeholder={name}
          onSave={(value) => change({ op: 'renameStrip', address: s.address, name: value })}
          onCancel={() => setEditing(null)}
        />
      ) : editing === 'remove' ? (
        <Confirm
          text={t.strips.confirmRemove(name)}
          confirm={t.strips.remove}
          onConfirm={() => change({ op: 'removeStrip', address: s.address })}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div className="row-wrap">
          <select
            className="select"
            aria-label={t.strips.groupOf(name)}
            value={s.group ?? ''}
            onChange={(e) => change({ op: 'moveStrip', address: s.address, group: e.target.value || null })}
          >
            <option value="">{t.strips.noGroup}</option>
            {strips.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {groupName(g)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="button small"
            aria-label={t.strips.blinkOf(name)}
            disabled={!canBlink || !s.connected}
            onClick={onBlink}
          >
            {blinking ? '…' : t.strips.blink}
          </button>
          <button type="button" className="button small" aria-label={t.strips.renameOf(name)} onClick={() => setEditing('rename')}>
            {t.strips.rename}
          </button>
          <button type="button" className="button small" aria-label={t.strips.removeOf(name)} onClick={() => setEditing('remove')}>
            {t.strips.remove}
          </button>
        </div>
      )}

      {group ? (
        <p className="hint">{t.strips.inGroup(groupName(group))}</p>
      ) : (
        <>
          <FlagBoxes
            label={name}
            nightLight={s.nightLight}
            offWithPc={s.offWithPc}
            onChange={(f) => change({ op: 'setStripFlags', address: s.address, ...f })}
          />
          {/* Released by hand: its checkboxes do nothing until it is connected again. */}
          {!s.connected && (s.nightLight || s.offWithPc) && <p className="hint note">{t.strips.releasedNote}</p>}
        </>
      )}
    </li>
  )
}
