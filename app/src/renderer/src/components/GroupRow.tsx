import type { GroupSetting, StripSetting, StripsOp } from '@shared/strips'
import { useI18n } from '../i18n/I18nProvider'
import { Confirm } from './Confirm'
import { FlagBoxes } from './FlagBoxes'
import { InlineEdit } from './InlineEdit'
import { Switch } from './Switch'

interface Props {
  group: GroupSetting
  /** The group's strips, in list order. */
  members: StripSetting[]
  name: string
  /** Which inline form this row shows, if any. */
  editing: 'rename' | 'delete' | null
  setEditing(kind: 'rename' | 'delete' | null): void
  change(op: StripsOp): void
}

/** One group in "My strips": members, connection switch, join/split, actions, checkboxes. */
export function GroupRow({ group: g, members, name, editing, setEditing, change }: Props) {
  const { t } = useI18n()
  const released = members.filter((s) => !s.connected).length
  // "Connected" only when every member is; switching it connects or releases them all.
  const connected = members.length > 0 && released === 0
  return (
    <li className="strip-row group-row">
      <div className="row">
        <div className="grow">
          <div className="label">{name}</div>
          <div className="hint">
            {t.strips.members(members.length)}
            {!g.joined && ` · ${t.strips.splitNote}`}
          </div>
        </div>
        <Switch
          checked={connected}
          label={t.strips.connectionOf(name)}
          disabled={members.length === 0}
          onToggle={() => change({ op: 'setGroupConnected', id: g.id, connected: !connected })}
        />
      </div>
      {editing === 'rename' ? (
        <InlineEdit
          initial={g.name}
          label={t.strips.renameOf(name)}
          onSave={(value) => change({ op: 'renameGroup', id: g.id, name: value })}
          onCancel={() => setEditing(null)}
        />
      ) : editing === 'delete' ? (
        <Confirm
          text={t.strips.confirmDeleteGroup(name)}
          confirm={t.strips.deleteGroup}
          onConfirm={() => change({ op: 'deleteGroup', id: g.id })}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div className="row-wrap">
          <button type="button" className="button small" onClick={() => change({ op: 'setGroupJoined', id: g.id, joined: !g.joined })}>
            {g.joined ? t.strips.split : t.strips.join}
          </button>
          <button type="button" className="button small" aria-label={t.strips.renameOf(name)} onClick={() => setEditing('rename')}>
            {t.strips.rename}
          </button>
          <button type="button" className="button small" aria-label={t.strips.removeOf(name)} onClick={() => setEditing('delete')}>
            {t.strips.deleteGroup}
          </button>
        </div>
      )}
      <FlagBoxes
        label={name}
        nightLight={g.nightLight}
        offWithPc={g.offWithPc}
        onChange={(f) => change({ op: 'setGroupFlags', id: g.id, ...f })}
      />
      {released > 0 && (g.nightLight || g.offWithPc) && <p className="hint note">{t.strips.releasedNote}</p>}
    </li>
  )
}
