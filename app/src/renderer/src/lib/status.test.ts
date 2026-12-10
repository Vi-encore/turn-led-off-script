import { describe, expect, it } from 'vitest'
import { describeStatus, errorMessage } from './status'
import { en } from '../i18n/en'
import { uk } from '../i18n/uk'

describe('describeStatus', () => {
  it.each([
    [{ kind: 'starting' }, null, 'Запускаю сервіс…', false],
    [{ kind: 'restarting', error: 'exit code 1', retryInMs: 1000 }, null, 'Сервіс перезапускається…', false],
    [{ kind: 'failed', error: 'bad version' }, null, 'Сервіс не працює', false],
    [{ kind: 'stopped' }, null, 'Сервіс зупинено', false],
    [{ kind: 'ready' }, 'none', 'Стрічку не додано', false],
    [{ kind: 'ready' }, 'connecting', 'Підключаюся…', false],
    [{ kind: 'ready' }, 'connected', 'Підключено', true],
    [{ kind: 'ready' }, 'disconnected', 'Немає зв’язку зі стрічкою', false],
    [{ kind: 'ready' }, 'released', 'Відключено вами', false],
    [{ kind: 'ready' }, null, 'Підключаюся…', false],
  ] as const)('%j + %j → %s', (service, state, text, enabled) => {
    const view = describeStatus(service, state, uk)
    expect(view.text).toBe(text)
    expect(view.controlsEnabled).toBe(enabled)
  })

  it('a group tab says how many strips are connected', () => {
    expect(describeStatus({ kind: 'ready' }, 'connected', uk, { connected: 1, total: 2 })).toMatchObject({
      text: 'Підключено 1 з 2',
      controlsEnabled: true,
    })
    expect(describeStatus({ kind: 'ready' }, 'connected', en, { connected: 2, total: 2 }).text).toBe('Connected')
  })

  it('shows the error detail when the service is restarting', () => {
    expect(describeStatus({ kind: 'restarting', error: 'exit code 1', retryInMs: 2000 }, null, uk).detail).toBe('exit code 1')
  })

  it('says a known restart reason in words, in the current language', () => {
    const status = { kind: 'restarting', error: 'terminated by Windows (exit 1073807364)', reason: 'terminated_by_windows', retryInMs: 60_000 } as const
    expect(describeStatus(status, null, uk).detail).toBe('Windows завершила сервіс')
    expect(describeStatus(status, null, en).detail).toBe('Windows terminated the service')
  })
})

describe('errorMessage', () => {
  it('translates known codes and falls back to the message', () => {
    expect(errorMessage({ code: 'not_connected', message: 'x' }, uk)).toBe('Стрічка не підключена')
    expect(errorMessage({ code: 'not_connected', message: 'x' }, en)).toBe('The strip is not connected')
    expect(errorMessage(new Error('Weird'), uk)).toBe('Weird')
    expect(errorMessage({}, en)).toBe('Something went wrong')
  })
})
