// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Popup } from './Popup'
import { installFakeLed, languageInfo, sampleState } from './testing/fakeLed'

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
})
