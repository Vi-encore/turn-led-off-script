// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ScanResult } from '@shared/protocol'
import { I18nProvider } from '../i18n/I18nProvider'
import { installFakeLed } from '../testing/fakeLed'
import { deskSettings, TABLE } from '../testing/twoStrips'
import { signalBars } from '../lib/devices'
import { AddStripDialog } from './AddStripDialog'

afterEach(cleanup)

const STRONG = 'AA:AA:AA:AA:AA:01'
const WEAK = 'AA:AA:AA:AA:AA:02'
const found: ScanResult[] = [
  { address: '11:11:11:11:11:11', name: 'Headphones', rssi: -40, likely_strip: false },
  { address: WEAK, name: 'ELK-BLEDDM', rssi: -88, likely_strip: true },
  { address: TABLE, name: 'ELK-BLEDDM', rssi: -50, likely_strip: true },
  { address: STRONG, name: 'ELK-BLEDDM', rssi: -55, likely_strip: true },
]

async function openDialog(results: ScanResult[] = found) {
  const fake = installFakeLed({ strips: deskSettings })
  fake.led.scan.mockResolvedValue(results as never)
  const onClose = vi.fn()
  render(
    <I18nProvider>
      <AddStripDialog strips={deskSettings} onClose={onClose} onError={(e) => { throw e }} />
    </I18nProvider>,
  )
  await act(async () => {})
  return { ...fake, onClose }
}

describe('AddStripDialog', () => {
  it('scans at once and lists new devices, likely strips first by signal, without added ones', async () => {
    const fake = await openDialog()
    expect(fake.led.scan).toHaveBeenCalledWith(5)
    const items = screen.getAllByRole('listitem')
    expect(items.map((i) => i.querySelector('.mono')!.textContent)).toEqual([STRONG, WEAK, '11:11:11:11:11:11'])
    expect(screen.queryByText(TABLE)).toBeNull()
  })

  it('shows the signal strength', async () => {
    await openDialog()
    expect(screen.getByRole('img', { name: 'Сигнал -55 dBm' })).toBeTruthy()
    expect(signalBars(-55)).toBe(4)
    expect(signalBars(-88)).toBe(1)
    expect(signalBars(null)).toBe(0)
  })

  it('blinks a device before choosing', async () => {
    const fake = await openDialog()
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Блимнути ELK-BLEDDM' })[1])
    })
    expect(fake.led.identify).toHaveBeenCalledWith(WEAK)
  })

  it('adds the chosen device with a name and a group', async () => {
    const fake = await openDialog()
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Вибрати ELK-BLEDDM' })[0])
    })
    expect((screen.getByRole('textbox', { name: 'Назва' }) as HTMLInputElement).placeholder).toBe('Стрічка 4')
    fireEvent.change(screen.getByRole('textbox', { name: 'Назва' }), { target: { value: 'Shelf 2' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Група' }), { target: { value: 'g1' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Додати' }))
    })
    expect(fake.led.changeStrips).toHaveBeenCalledWith({ op: 'addStrip', address: STRONG, name: 'Shelf 2', group: 'g1' })
    expect(fake.onClose).toHaveBeenCalled()
  })

  it('goes back to the list', async () => {
    await openDialog()
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Вибрати ELK-BLEDDM' })[0])
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Назад' }))
    })
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
  })

  it('says when nothing new is found and scans again', async () => {
    const fake = await openDialog([found[2]])
    expect(screen.getByText(/Нових пристроїв не знайдено/)).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Шукати знову' }))
    })
    expect(fake.led.scan).toHaveBeenCalledTimes(2)
  })

  it('closes on Escape and with the close button', async () => {
    const fake = await openDialog()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Закрити' }))
    expect(fake.onClose).toHaveBeenCalledTimes(2)
  })
})
