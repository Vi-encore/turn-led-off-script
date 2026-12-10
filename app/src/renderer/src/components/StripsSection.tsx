import { useState } from 'react'
import type { LedState } from '@shared/protocol'
import { stripName, type GroupSetting, type StripSetting, type StripsOp, type StripsSettings } from '@shared/strips'
import { useI18n } from '../i18n/I18nProvider'
import { connectionTone } from '../lib/status'
import { AddStripDialog } from './AddStripDialog'
import { Confirm, InlineEdit } from './InlineEdit'

interface Props {
  strips: StripsSettings | null
  state: LedState | null
  serviceReady: boolean
  onError(error: unknown): void
}

type Editing = { kind: 'renameStrip' | 'removeStrip'; address: string } | { kind: 'renameGroup' | 'deleteGroup'; id: string } | { kind: 'newGroup' } | null

/**
 * "My strips": every strip and group with their settings. Every change is
 * one operation for the main process, which saves it and tells the service.
 */
export function StripsSection({ strips, state, serviceReady, onError }: Props) {
  const { t } = useI18n()
  const [editing, setEditing] = useState<Editing>(null)
  const [adding, setAdding] = useState(false)
  const [blinking, setBlinking] = useState<string | null>(null)

  if (!strips) return null
  const change = (op: StripsOp) => {
    setEditing(null)
    void window.led.changeStrips(op).catch(onError)
  }
  const blink = async (address: string) => {
    setBlinking(address)
    try {
      await window.led.identify(address)
    } catch (e) {
      onError(e)
    } finally {
      setBlinking(null)
    }
  }
  const groupName = (g: GroupSetting) => g.name || t.unnamedGroup

  const stripRow = (s: StripSetting) => {
    const name = stripName(strips, s.address, t.stripN)
    const connection = state?.strips.find((x) => x.address === s.address)?.connection ?? 'connecting'
    const group = strips.groups.find((g) => g.id === s.group)
    const flags = group ?? s
    const released = group ? !strips.strips.some((x) => x.group === group.id && x.connected) : !s.connected
    const isEditing = (kind: string) => editing && 'address' in editing && editing.kind === kind && editing.address === s.address
    return (
      <li key={s.address} className="strip-row">
        <div className="row">
          <span className={`dot dot-${connectionTone(connection)}`} aria-hidden="true" />
          <div className="grow">
            <div>{name}</div>
            <div className="hint">
              {t.connection[connection]} · <span className="mono">{s.address}</span>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={s.connected}
            aria-label={t.strips.connectionOf(name)}
            className={`switch ${s.connected ? 'switch-on' : ''}`}
            onClick={() => change({ op: 'setStripConnected', address: s.address, connected: !s.connected })}
          >
            <span className="switch-knob" />
          </button>
        </div>

        {isEditing('renameStrip') ? (
          <InlineEdit
            initial={s.name}
            label={t.strips.renameOf(name)}
            placeholder={name}
            onSave={(value) => change({ op: 'renameStrip', address: s.address, name: value })}
            onCancel={() => setEditing(null)}
          />
        ) : isEditing('removeStrip') ? (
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
              disabled={!serviceReady || !s.connected || blinking !== null}
              onClick={() => void blink(s.address)}
            >
              {blinking === s.address ? '…' : t.strips.blink}
            </button>
            <button type="button" className="button small" aria-label={t.strips.renameOf(name)} onClick={() => setEditing({ kind: 'renameStrip', address: s.address })}>
              {t.strips.rename}
            </button>
            <button type="button" className="button small" aria-label={t.strips.removeOf(name)} onClick={() => setEditing({ kind: 'removeStrip', address: s.address })}>
              {t.strips.remove}
            </button>
          </div>
        )}

        {group ? (
          <p className="hint">{t.strips.inGroup(groupName(group))}</p>
        ) : (
          <FlagBoxes
            label={name}
            nightLight={s.nightLight}
            offWithPc={s.offWithPc}
            onChange={(f) => change({ op: 'setStripFlags', address: s.address, ...f })}
          />
        )}
        {released && (flags.nightLight || flags.offWithPc) && !group && <p className="hint note">{t.strips.releasedNote}</p>}
      </li>
    )
  }

  const groupRow = (g: GroupSetting) => {
    const name = groupName(g)
    const members = strips.strips.filter((s) => s.group === g.id)
    const connected = members.length > 0 && members.every((s) => s.connected)
    const anyReleased = members.some((s) => !s.connected)
    const isEditing = (kind: string) => editing && 'id' in editing && editing.kind === kind && editing.id === g.id
    return (
      <li key={g.id} className="strip-row group-row">
        <div className="row">
          <div className="grow">
            <div className="label">{name}</div>
            <div className="hint">
              {t.strips.members(members.length)}
              {!g.joined && ` · ${t.strips.splitNote}`}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={connected}
            aria-label={t.strips.connectionOf(name)}
            className={`switch ${connected ? 'switch-on' : ''}`}
            disabled={members.length === 0}
            onClick={() => change({ op: 'setGroupConnected', id: g.id, connected: !connected })}
          >
            <span className="switch-knob" />
          </button>
        </div>
        {isEditing('renameGroup') ? (
          <InlineEdit
            initial={g.name}
            label={t.strips.renameOf(name)}
            onSave={(value) => change({ op: 'renameGroup', id: g.id, name: value })}
            onCancel={() => setEditing(null)}
          />
        ) : isEditing('deleteGroup') ? (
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
            <button type="button" className="button small" aria-label={t.strips.renameOf(name)} onClick={() => setEditing({ kind: 'renameGroup', id: g.id })}>
              {t.strips.rename}
            </button>
            <button type="button" className="button small" aria-label={t.strips.removeOf(name)} onClick={() => setEditing({ kind: 'deleteGroup', id: g.id })}>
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
        {anyReleased && (g.nightLight || g.offWithPc) && <p className="hint note">{t.strips.releasedNote}</p>}
      </li>
    )
  }

  return (
    <section className="card">
      <span className="label">{t.strips.title}</span>
      {strips.strips.length === 0 && <p className="hint">{t.strips.empty}</p>}
      <ul className="list">{strips.strips.map(stripRow)}</ul>
      {strips.groups.length > 0 && <ul className="list">{strips.groups.map(groupRow)}</ul>}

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

function FlagBoxes({
  label,
  nightLight,
  offWithPc,
  onChange,
}: {
  label: string
  nightLight: boolean
  offWithPc: boolean
  onChange(flags: { nightLight?: boolean; offWithPc?: boolean }): void
}) {
  const { t } = useI18n()
  return (
    <div className="row-wrap flags">
      <label className="check">
        <input
          type="checkbox"
          checked={nightLight}
          aria-label={`${t.strips.nightLight}: ${label}`}
          onChange={(e) => onChange({ nightLight: e.target.checked })}
        />
        {t.strips.nightLight}
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={offWithPc}
          aria-label={`${t.strips.offWithPc}: ${label}`}
          onChange={(e) => onChange({ offWithPc: e.target.checked })}
        />
        {t.strips.offWithPc}
      </label>
    </div>
  )
}
