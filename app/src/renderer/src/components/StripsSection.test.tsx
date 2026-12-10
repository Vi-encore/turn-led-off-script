// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { StripsSettings } from '@shared/strips'
import { I18nProvider } from '../i18n/I18nProvider'
import { installFakeLed, sampleStrip } from '../testing/fakeLed'
import { BED, deskSettings, deskState, SHELF, TABLE } from '../testing/twoStrips'
import { StripsSection } from './StripsSection'

afterEach(cleanup)

async function renderList(strips: StripsSettings = deskSettings, state = deskState()) {
  const fake = installFakeLed({ strips, state })
  const onError = (e: unknown) => {
    throw e
  }
  const view = render(
    <I18nProvider>
      <StripsSection strips={strips} state={state} serviceReady onError={onError} />
    </I18nProvider>,
  )
  await act(async () => {})
  const rerender = (s: StripsSettings, st = state) =>
    view.rerender(
      <I18nProvider>
        <StripsSection strips={s} state={st} serviceReady onError={onError} />
      </I18nProvider>,
    )
  return { ...fake, rerender }
}

const click = (el: HTMLElement) =>
  act(async () => {
    fireEvent.click(el)
  })

describe('StripsSection', () => {
  it('lists strips with status and groups with their members', async () => {
    await renderList()
    expect(screen.getByText('Table')).toBeTruthy()
    expect(screen.getByText('Desk', { selector: '.label' })).toBeTruthy()
    expect(screen.getByText('2 стрічки')).toBeTruthy()
    expect(screen.getAllByText(/підключена/)).toHaveLength(3)
  })

  it('"Strip N" for a strip without a name', async () => {
    await renderList({ strips: [{ ...deskSettings.strips[2], name: '' }], groups: [] })
    expect(screen.getByText('Стрічка 1')).toBeTruthy()
  })

  it('moves a strip to a group with the selector', async () => {
    const fake = await renderList()
    fireEvent.change(screen.getByRole('combobox', { name: 'Група для Bed' }), { target: { value: 'g1' } })
    await act(async () => {})
    expect(fake.led.changeStrips).toHaveBeenCalledWith({ op: 'moveStrip', address: BED, group: 'g1' })
  })

  it('switches a strip’s connection off', async () => {
    const fake = await renderList()
    await click(screen.getByRole('switch', { name: 'Підключення Bed' }))
    expect(fake.led.changeStrips).toHaveBeenCalledWith({ op: 'setStripConnected', address: BED, connected: false })
  })

  it('releases a whole group', async () => {
    const fake = await renderList()
    await click(screen.getByRole('switch', { name: 'Підключення Desk' }))
    expect(fake.led.changeStrips).toHaveBeenCalledWith({ op: 'setGroupConnected', id: 'g1', connected: false })
  })

  it('blinks a strip', async () => {
    const fake = await renderList()
    await click(screen.getByRole('button', { name: 'Блимнути Shelf' }))
    expect(fake.led.identify).toHaveBeenCalledWith(SHELF)
  })

  it('renames a strip with Enter', async () => {
    const fake = await renderList()
    await click(screen.getByRole('button', { name: 'Перейменувати Table' }))
    const input = screen.getByRole('textbox', { name: 'Перейменувати Table' })
    fireEvent.change(input, { target: { value: 'Desk lamp' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    expect(fake.led.changeStrips).toHaveBeenCalledWith({ op: 'renameStrip', address: TABLE, name: 'Desk lamp' })
  })

  it('removes a strip only after confirming', async () => {
    const fake = await renderList()
    await click(screen.getByRole('button', { name: 'Видалити Bed' }))
    expect(fake.led.changeStrips).not.toHaveBeenCalled()
    const confirm = screen.getByRole('alertdialog')
    await click(within(confirm).getByRole('button', { name: 'Видалити' }))
    expect(fake.led.changeStrips).toHaveBeenCalledWith({ op: 'removeStrip', address: BED })
  })

  it('a grouped strip shows the group’s settings instead of its own checkboxes', async () => {
    await renderList()
    expect(screen.queryByRole('checkbox', { name: 'Нічник: Table' })).toBeNull()
    expect(screen.getAllByText('Нічник і вимкнення з ПК — як у групі «Desk»')).toHaveLength(2)
    expect((screen.getByRole('checkbox', { name: 'Нічник: Desk' }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole('checkbox', { name: 'Нічник: Bed' }) as HTMLInputElement).checked).toBe(false)
  })

  it('sets checkboxes of a strip and of a group', async () => {
    const fake = await renderList()
    await click(screen.getByRole('checkbox', { name: 'Нічник: Bed' }))
    await click(screen.getByRole('checkbox', { name: 'Вимикати разом із ПК: Desk' }))
    expect(fake.led.changeStrips).toHaveBeenCalledWith({ op: 'setStripFlags', address: BED, nightLight: true })
    expect(fake.led.changeStrips).toHaveBeenCalledWith({ op: 'setGroupFlags', id: 'g1', offWithPc: false })
  })

  it('says Night Light does not act on a released strip', async () => {
    const released = { ...deskSettings, strips: deskSettings.strips.map((s) => (s.address === BED ? { ...s, connected: false } : s)) }
    const state = deskState()
    state.strips[2] = sampleStrip({ address: BED, connection: 'released' })
    await renderList(released, state)
    expect(screen.getByText('Відключена: нічник і вимкнення з ПК на неї не діють.')).toBeTruthy()
    expect(screen.getByText(/відключена ·/)).toBeTruthy()
  })

  it('splits, renames and deletes a group', async () => {
    const fake = await renderList()
    await click(screen.getByRole('button', { name: 'Роз’єднати' }))
    expect(fake.led.changeStrips).toHaveBeenCalledWith({ op: 'setGroupJoined', id: 'g1', joined: false })
    await click(screen.getByRole('button', { name: 'Видалити Desk' }))
    await click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Видалити групу' }))
    expect(fake.led.changeStrips).toHaveBeenCalledWith({ op: 'deleteGroup', id: 'g1' })
  })

  it('a split group offers to join again', async () => {
    await renderList({ ...deskSettings, groups: [{ ...deskSettings.groups[0], joined: false }] })
    expect(screen.getByRole('button', { name: 'Об’єднати' })).toBeTruthy()
    expect(screen.getByText(/роз’єднана/)).toBeTruthy()
  })

  it('creates a group', async () => {
    const fake = await renderList()
    await click(screen.getByRole('button', { name: 'Нова група' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Назва групи' }), { target: { value: 'Bedroom' } })
    await click(screen.getByRole('button', { name: 'Створити' }))
    expect(fake.led.changeStrips).toHaveBeenCalledWith({ op: 'createGroup', name: 'Bedroom' })
  })

  it('does not create a group without a name', async () => {
    const fake = await renderList()
    await click(screen.getByRole('button', { name: 'Нова група' }))
    await click(screen.getByRole('button', { name: 'Створити' }))
    expect(fake.led.changeStrips).not.toHaveBeenCalled()
  })
})
