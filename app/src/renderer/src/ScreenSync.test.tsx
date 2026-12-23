// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { App } from './App'
import { Popup } from './Popup'
import { installFakeLed, ledError, SAMPLE_ADDRESS, sampleState, screenSyncInfo } from './testing/fakeLed'
import { BED, deskSettings, deskState } from './testing/twoStrips'

afterEach(cleanup)

async function show(page: 'window' | 'popup', initial?: Parameters<typeof installFakeLed>[0]) {
  const fake = installFakeLed(initial)
  render(page === 'window' ? <App /> : <Popup />)
  await act(async () => {})
  return fake
}
const toggle = () => screen.getByRole('switch', { name: 'Колір екрана' }) as HTMLButtonElement
const isOn = () => toggle().getAttribute('aria-checked') === 'true'
const click = (element: Element) => act(async () => void fireEvent.click(element))
const TABLE = { strip: SAMPLE_ADDRESS }
const second = { id: '2', name: '', width: 1920, height: 1080, primary: false }

describe('screen color in the window', () => {
  it('switches on and off', async () => {
    const fake = await show('window')
    expect(isOn()).toBe(false)
    expect(screen.queryByRole('radio', { name: 'Відео' })).toBeNull()
    await click(toggle())
    expect(fake.led.setScreenSync).toHaveBeenLastCalledWith(TABLE)
    expect(isOn()).toBe(true)
    await click(toggle())
    expect(fake.led.setScreenSync).toHaveBeenLastCalledWith(null)
    expect(isOn()).toBe(false)
  })

  it('changes the mode while it is on', async () => {
    const fake = await show('window', { screenSync: screenSyncInfo({ target: TABLE }) })
    expect(screen.getByRole('radio', { name: 'Відео' }).getAttribute('aria-checked')).toBe('true')
    await click(screen.getByRole('radio', { name: 'Гра' }))
    expect(fake.led.changeScreenSync).toHaveBeenCalledWith({ mode: 'fast' })
    expect(screen.getByRole('radio', { name: 'Гра' }).getAttribute('aria-checked')).toBe('true')
  })

  it('makes the white warmer while it is on', async () => {
    const fake = await show('window', { screenSync: screenSyncInfo({ target: TABLE }) })
    const slider = screen.getByRole('slider', { name: 'Відтінок білого' }) as HTMLInputElement
    expect(slider.value).toBe('60')
    await act(async () => void fireEvent.change(slider, { target: { value: '80' } }))
    expect(fake.led.changeScreenSync).toHaveBeenCalledWith({ warmth: 80 })
    expect(slider.value).toBe('80')
  })

  it('offers the monitor only when there are several', async () => {
    const on = screenSyncInfo({ target: TABLE })
    const fake = await show('window', { screenSync: on })
    expect(screen.queryByRole('combobox', { name: 'Монітор' })).toBeNull()
    act(() => void fake.emitScreenSync({ monitors: [...on.monitors, second] }))
    expect(screen.getByRole('option', { name: '2: 1920×1080' })).toBeTruthy()
    await act(async () => void fireEvent.change(screen.getByRole('combobox', { name: 'Монітор' }), { target: { value: '2' } }))
    expect(fake.led.changeScreenSync).toHaveBeenCalledWith({ displayId: '2' })
  })

  it('replaces the color picker with a note, and leaves brightness', async () => {
    await show('window', { screenSync: screenSyncInfo({ target: TABLE }) })
    expect(screen.getByText(/Зараз колір задає екран/)).toBeTruthy()
    expect(document.querySelector('.react-colorful')).toBeNull()
    expect((screen.getByRole('slider', { name: 'Яскравість' }) as HTMLInputElement).disabled).toBe(false)
  })

  it('cannot be switched on without a connection, but can be switched off', async () => {
    const fake = await show('window', { state: sampleState({ connection: 'disconnected' }) })
    expect(toggle().disabled).toBe(true)
    act(() => void fake.emitScreenSync({ target: TABLE }))
    expect(toggle().disabled).toBe(false)
  })

  it('moves to another tab', async () => {
    const fake = await show('window', { strips: deskSettings, state: deskState(), screenSync: screenSyncInfo({ target: { strip: BED } }) })
    expect(isOn()).toBe(false)
    await click(toggle())
    expect(fake.led.setScreenSync).toHaveBeenCalledWith({ group: 'g1' })
    await click(screen.getByRole('tab', { name: /Bed/ }))
    expect(isOn()).toBe(false)
  })

  it('says why it is off: a refused start, a failed capture', async () => {
    const fake = await show('window')
    fake.led.setScreenSync.mockRejectedValueOnce(ledError('not_connected'))
    await click(toggle())
    expect(screen.getByRole('alert').textContent).toBe('Стрічка не підключена')
    act(() => void fake.emitScreenSync({ captureFailed: true }))
    expect(screen.getByText(/Не вдалося захопити екран/)).toBeTruthy()
  })
})

describe('screen color in the tray panel', () => {
  it('has only the switch, and follows a change made in the window', async () => {
    const fake = await show('popup')
    expect(isOn()).toBe(false)
    act(() => void fake.emitScreenSync({ target: TABLE }))
    expect(isOn()).toBe(true)
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('is in the expanded row of a group', async () => {
    const fake = await show('popup', { strips: deskSettings, state: deskState() })
    await click(screen.getByRole('button', { name: 'Налаштувати Desk' }))
    await click(toggle())
    expect(fake.led.setScreenSync).toHaveBeenCalledWith({ group: 'g1' })
  })
})
