// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../i18n/I18nProvider'
import { appearanceInfo, installFakeLed } from '../testing/fakeLed'
import { AppearanceCard, SAVE_DELAY_MS } from './AppearanceCard'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  document.documentElement.removeAttribute('style')
})

async function renderCard(initial?: Parameters<typeof installFakeLed>[0]) {
  const fake = installFakeLed({ language: 'en', ...initial })
  const onError = vi.fn()
  render(
    <I18nProvider>
      <AppearanceCard onError={onError} />
    </I18nProvider>,
  )
  await act(async () => {})
  return { ...fake, onError }
}

const accentVar = () => document.documentElement.style.getPropertyValue('--accent')
const radio = (name: string) => screen.getByRole('radio', { name })

describe('AppearanceCard', () => {
  it('marks the saved preset', async () => {
    await renderCard()
    expect(radio('Violet').getAttribute('aria-checked')).toBe('true')
    expect(radio('Green').getAttribute('aria-checked')).toBe('false')
  })

  it('picking a preset paints at once and saves its hex', async () => {
    const { led } = await renderCard()
    await act(async () => fireEvent.click(radio('Green')))
    expect(led.setAppearance).toHaveBeenCalledWith({ accent: '#24884a' })
    expect(accentVar()).toBe('#24884a')
    expect(radio('Green').getAttribute('aria-checked')).toBe('true')
  })

  it('"As in Windows" shows and uses the Windows color', async () => {
    const { led } = await renderCard()
    await act(async () => fireEvent.click(radio('As in Windows')))
    expect(led.setAppearance).toHaveBeenCalledWith({ accent: 'system' })
    expect(accentVar()).toBe('#0078d4')
  })

  it('"As in Windows" is unavailable when Windows gives no accent', async () => {
    await renderCard({ appearance: appearanceInfo({ systemAccent: null }) })
    expect((radio('As in Windows') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Windows does not report an accent color.')).toBeTruthy()
  })

  it('changes the theme', async () => {
    const { led } = await renderCard()
    await act(async () => fireEvent.change(screen.getByLabelText('Theme'), { target: { value: 'dark' } }))
    expect(led.setAppearance).toHaveBeenCalledWith({ theme: 'dark' })
  })

  it('a custom color drag previews every move and saves once when it settles', async () => {
    const { led } = await renderCard()
    fireEvent.click(radio('Custom color'))
    const hue = document.querySelector('.react-colorful__hue .react-colorful__interactive') as HTMLElement
    const saturation = document.querySelector('.react-colorful__saturation .react-colorful__interactive') as HTMLElement
    vi.useFakeTimers()
    // react-colorful moves on arrow keys (it reads keyCode), which needs no layout in jsdom.
    fireEvent.keyDown(saturation, { key: 'ArrowRight', keyCode: 39 })
    const first = accentVar()
    fireEvent.keyDown(hue, { key: 'ArrowRight', keyCode: 39 })
    fireEvent.keyDown(hue, { key: 'ArrowRight', keyCode: 39 })
    const last = accentVar()
    expect(first).toMatch(/^#[0-9a-f]{6}$/)
    expect(first).not.toBe('#6c5ce7')
    expect(last).not.toBe(first)
    expect(led.setAppearance).not.toHaveBeenCalled()
    await act(async () => vi.advanceTimersByTime(SAVE_DELAY_MS))
    expect(led.setAppearance).toHaveBeenCalledTimes(1)
    expect(led.setAppearance).toHaveBeenCalledWith({ accent: last })
  })

  it('follows a change made in the other window', async () => {
    const { emitAppearance } = await renderCard()
    act(() => emitAppearance(appearanceInfo({ accent: '#d83a50' })))
    expect(radio('Red').getAttribute('aria-checked')).toBe('true')
  })
})
