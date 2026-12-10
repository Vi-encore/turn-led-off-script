// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import { installFakeLed, ledError, SAMPLE_ADDRESS, sampleState } from './testing/fakeLed'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

async function renderApp(initial?: Parameters<typeof installFakeLed>[0]) {
  const fake = installFakeLed(initial)
  render(<App />)
  await act(async () => {}) // let getState/getServiceStatus resolve
  return fake
}

describe('App', () => {
  it('shows the connected state with enabled controls', async () => {
    await renderApp()
    expect(screen.getByText('Підключено')).toBeTruthy()
    expect((screen.getByRole('switch', { name: 'Живлення' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole('slider', { name: 'Яскравість' }) as HTMLInputElement).disabled).toBe(false)
  })

  it('disables strip controls while not connected, keeping last values', async () => {
    await renderApp({ state: sampleState({ connection: 'disconnected', brightness: 35 }) })
    expect((screen.getByRole('switch', { name: 'Живлення' }) as HTMLButtonElement).disabled).toBe(true)
    const slider = screen.getByRole('slider', { name: 'Яскравість' }) as HTMLInputElement
    expect(slider.disabled).toBe(true)
    expect(slider.value).toBe('35')
  })

  it('follows state events pushed by the service', async () => {
    const fake = await renderApp()
    act(() => fake.emitState(sampleState({ power: true })))
    expect(screen.getByRole('switch', { name: 'Живлення' }).getAttribute('aria-checked')).toBe('true')
  })

  it('shows the service status changes', async () => {
    const fake = await renderApp()
    act(() => fake.emitStatus({ kind: 'restarting', error: 'exit code 1', retryInMs: 1000 }))
    expect(screen.getByText('Сервіс перезапускається…')).toBeTruthy()
    expect((screen.getByRole('switch', { name: 'Живлення' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('on a failed power command shows a message that goes away, toggle stays real', async () => {
    const fake = await renderApp()
    vi.useFakeTimers()
    fake.led.setPower.mockRejectedValueOnce(ledError('not_connected'))
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Живлення' }))
    })
    expect(screen.getByRole('alert').textContent).toBe('Стрічка не підключена')
    expect(screen.getByRole('switch', { name: 'Живлення' }).getAttribute('aria-checked')).toBe('false')
    act(() => vi.advanceTimersByTime(4000))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('sends commands to the shown strip', async () => {
    const fake = await renderApp()
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Живлення' }))
    })
    expect(fake.led.setPower).toHaveBeenCalledWith({ strip: SAMPLE_ADDRESS }, true)
  })

  it('toggles Night Light for the shown strip', async () => {
    const fake = await renderApp()
    const toggle = screen.getByRole('switch', { name: 'Синхронізація з нічником' })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    await act(async () => {
      fireEvent.click(toggle)
    })
    expect(fake.led.changeStrips).toHaveBeenCalledWith({ op: 'setStripFlags', address: SAMPLE_ADDRESS, nightLight: false })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
  })

  it('says no strip is added and offers to add one', async () => {
    await renderApp({ strips: { strips: [], groups: [] }, state: sampleState({}, { strips: [] }) })
    expect(screen.getByText('Стрічку не додано')).toBeTruthy()
    expect((screen.getByRole('switch', { name: 'Живлення' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Ще немає жодної стрічки.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Додати стрічку' })).toBeTruthy()
  })

  it('shows no tabs for a single strip', async () => {
    await renderApp()
    expect(screen.queryByRole('tablist')).toBeNull()
  })

  it('starts in the language the main process resolved', async () => {
    await renderApp({ language: 'en' })
    expect(screen.getByText('Connected')).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Power' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add strip' })).toBeTruthy()
    expect(document.documentElement.lang).toBe('en')
  })

  it('switches the language at once and saves the choice', async () => {
    const fake = await renderApp()
    expect(document.documentElement.lang).toBe('uk')
    const select = screen.getByRole('combobox', { name: 'Мова' }) as HTMLSelectElement
    expect(select.value).toBe('auto')
    expect(screen.getByRole('option', { name: 'Як у системі (Українська)' })).toBeTruthy()
    await act(async () => {
      fireEvent.change(select, { target: { value: 'en' } })
    })
    expect(fake.led.setLanguage).toHaveBeenCalledWith('en')
    expect(screen.getByText('Connected')).toBeTruthy()
    expect((screen.getByRole('combobox', { name: 'Language' }) as HTMLSelectElement).value).toBe('en')
    expect(screen.getByRole('option', { name: 'System default (Українська)' })).toBeTruthy()
    expect(document.documentElement.lang).toBe('en')
  })

  it('falls back to English if the language cannot be read', async () => {
    const fake = installFakeLed()
    fake.led.getLanguage.mockRejectedValueOnce(new Error('no main'))
    render(<App />)
    await act(async () => {})
    expect(screen.getByText('Connected')).toBeTruthy()
  })

  it('start with Windows: shows and changes what Windows reports', async () => {
    const fake = await renderApp()
    const toggle = screen.getByRole('switch', { name: 'Запускати з Windows' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    await act(async () => {
      fireEvent.click(toggle)
    })
    expect(fake.led.setAutostart).toHaveBeenCalledWith(true)
    expect(toggle.getAttribute('aria-checked')).toBe('true')
  })

  it('start with Windows: re-reads when the window gets focus', async () => {
    const fake = await renderApp()
    fake.setSystemAutostart(true)
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(screen.getByRole('switch', { name: 'Запускати з Windows' }).getAttribute('aria-checked')).toBe('true')
  })
})
