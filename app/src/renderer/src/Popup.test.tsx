// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Popup } from './Popup'
import { installFakeLed, languageInfo, sampleState } from './testing/fakeLed'
import { BED, deskSettings, deskState } from './testing/twoStrips'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function renderPopup(initial?: Parameters<typeof installFakeLed>[0]) {
  const fake = installFakeLed(initial)
  render(<Popup />)
  await act(async () => {})
  return fake
}

describe('Popup', () => {
  it('shows the quick controls, without device and settings sections', async () => {
    await renderPopup()
    expect(screen.getByText('Підключено')).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Живлення' })).toBeTruthy()
    expect(screen.getByRole('slider', { name: 'Яскравість' })).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Синхронізація з нічником' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Знайти стрічку' })).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('follows state changes made elsewhere', async () => {
    const fake = await renderPopup()
    act(() => fake.emitState(sampleState({ power: true })))
    expect(screen.getByRole('switch', { name: 'Живлення' }).getAttribute('aria-checked')).toBe('true')
  })

  it('opens the main window', async () => {
    const fake = await renderPopup()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Відкрити вікно' }))
    })
    expect(fake.led.showMainWindow).toHaveBeenCalled()
  })

  it('hides itself on Escape', async () => {
    const fake = await renderPopup()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(fake.led.hidePopup).toHaveBeenCalled()
  })

  it('switches language when the main window changes it', async () => {
    const fake = await renderPopup()
    act(() => fake.emitLanguage(languageInfo('en')))
    expect(screen.getByRole('button', { name: 'Open window' })).toBeTruthy()
    expect(document.documentElement.lang).toBe('en')
  })

  it('with one strip shows that strip’s Night Light checkbox', async () => {
    const fake = await renderPopup()
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Синхронізація з нічником' }))
    })
    expect(fake.led.changeStrips).toHaveBeenCalledWith(expect.objectContaining({ op: 'setStripFlags', nightLight: false }))
  })
})

describe('Popup with several tabs', () => {
  it('lists the tabs as rows with status, color and a power switch', async () => {
    await renderPopup({ strips: deskSettings, state: deskState() })
    expect(screen.getByRole('button', { name: 'Налаштувати Desk' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Налаштувати Bed' })).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Живлення: Desk' }).getAttribute('aria-checked')).toBe('mixed')
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.queryByRole('switch', { name: 'Синхронізація з нічником' })).toBeNull()
  })

  it('switching off a row turns only that strip off', async () => {
    const fake = await renderPopup({ strips: deskSettings, state: deskState() })
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Живлення: Bed' }))
    })
    expect(fake.led.setPower).toHaveBeenCalledWith({ strip: BED }, false)
  })

  it('a row expands to its brightness and color', async () => {
    const fake = await renderPopup({ strips: deskSettings, state: deskState() })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Налаштувати Bed' }))
    })
    const slider = screen.getByRole('slider', { name: 'Яскравість' }) as HTMLInputElement
    expect(slider.value).toBe('30')
    await act(async () => {
      fireEvent.change(slider, { target: { value: '50' } })
    })
    expect(fake.led.setBrightness).toHaveBeenCalledWith({ strip: BED }, 50)
  })
})
