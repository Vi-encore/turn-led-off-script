// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { App } from './App'
import { installFakeLed, sampleStrip } from './testing/fakeLed'
import { BED, deskSettings, deskState, SHELF } from './testing/twoStrips'

afterEach(cleanup)

async function renderDesk(state = deskState()) {
  const fake = installFakeLed({ strips: deskSettings, state })
  render(<App />)
  await act(async () => {})
  return fake
}

describe('tabs', () => {
  it('one tab per joined group and per separate strip, in list order', async () => {
    await renderDesk()
    const tabs = within(screen.getByRole('tablist')).getAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['Desk', 'Bed'])
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
  })

  it('the group toggle shows partial and switching it turns the group on', async () => {
    const fake = await renderDesk()
    const power = screen.getByRole('switch', { name: 'Живлення' })
    expect(power.getAttribute('aria-checked')).toBe('mixed')
    await act(async () => {
      fireEvent.click(power)
    })
    expect(fake.led.setPower).toHaveBeenCalledWith({ group: 'g1' }, true)
  })

  it('the group color says mixed', async () => {
    await renderDesk()
    const color = screen.getByText('Колір').closest('section')!
    expect(within(color).getByText('різні')).toBeTruthy()
  })

  it('controls act on the selected tab', async () => {
    const fake = await renderDesk()
    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: 'Bed' }))
    })
    expect((screen.getByRole('slider', { name: 'Яскравість' }) as HTMLInputElement).value).toBe('30')
    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Живлення' }))
    })
    expect(fake.led.setPower).toHaveBeenCalledWith({ strip: BED }, false)
  })

  it('arrow keys move between tabs', async () => {
    await renderDesk()
    act(() => {
      fireEvent.keyDown(screen.getByRole('tab', { name: 'Desk' }), { key: 'ArrowRight' })
    })
    expect(screen.getByRole('tab', { name: 'Bed' }).getAttribute('aria-selected')).toBe('true')
  })

  it('a group tab with an unreachable strip says 1 of 2', async () => {
    const state = deskState()
    state.strips[1] = sampleStrip({ address: SHELF, group: 'g1', connection: 'disconnected' })
    state.groups[0].connected = 1
    await renderDesk(state)
    expect(screen.getByText('Підключено 1 з 2')).toBeTruthy()
  })

  it('a group tab lists its strips; one can be adjusted on its own', async () => {
    const fake = await renderDesk()
    const members = screen.getByText('Стрічки групи').closest('section')!
    expect(within(members).getByRole('button', { name: 'Налаштувати Table' })).toBeTruthy()
    await act(async () => {
      fireEvent.click(within(members).getByRole('button', { name: 'Налаштувати Shelf' }))
    })
    const sliders = within(members).getAllByRole('slider', { name: 'Яскравість' })
    expect(sliders).toHaveLength(1)
    await act(async () => {
      fireEvent.change(sliders[0], { target: { value: '20' } })
    })
    expect(fake.led.setBrightness).toHaveBeenCalledWith({ strip: SHELF }, 20)
    expect(fake.led.setBrightness).not.toHaveBeenCalledWith({ group: 'g1' }, expect.anything())
  })

  it('a removed tab falls back to the first one', async () => {
    const fake = await renderDesk()
    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: 'Bed' }))
    })
    await act(async () => {
      await window.led.changeStrips({ op: 'removeStrip', address: BED })
    })
    expect(fake.led.changeStrips).toHaveBeenCalled()
    // Only the group is left: it keeps its tab.
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Desk'])
    expect(screen.getByRole('tab', { name: 'Desk' }).getAttribute('aria-selected')).toBe('true')
  })
})
