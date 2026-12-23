import type { Language } from '@shared/api'

/**
 * Texts the main process shows itself (tray menu, tooltip, notification).
 * The window's texts live in the renderer's dictionaries; these are the few
 * that never pass through React.
 */
export interface TrayText {
  openWindow: string
  turnOn: string
  turnOff: string
  /** With several strips the power item acts on all of them. */
  turnOnAll: string
  turnOffAll: string
  nightLightSync: string
  screenColor: string
  /** The name of a strip without one. */
  stripN(n: number): string
  startWithWindows: string
  quit: string
  tooltip: {
    on: string
    off: string
    connecting: string
    noDevice: string
    serviceDown: string
    released: string
    someOn(on: number, total: number): string
    allOff: string
    /** Followed by the names of the strips that cannot be reached. */
    unreachable: string
    /** Added while a strip or group follows the screen. */
    screenColor: string
  }
  hint: { title: string; body: string }
}

export const TRAY_TEXT: Record<Language, TrayText> = {
  uk: {
    openWindow: 'Відкрити вікно',
    turnOn: 'Увімкнути стрічку',
    turnOff: 'Вимкнути стрічку',
    turnOnAll: 'Увімкнути всі стрічки',
    turnOffAll: 'Вимкнути всі стрічки',
    nightLightSync: 'Синхронізація з нічником',
    screenColor: 'Колір екрана',
    stripN: (n) => `Стрічка ${n}`,
    startWithWindows: 'Запускати з Windows',
    quit: 'Вийти',
    tooltip: {
      on: 'стрічка увімкнена',
      off: 'стрічка вимкнена',
      connecting: 'немає зв’язку зі стрічкою',
      noDevice: 'стрічку не додано',
      serviceDown: 'сервіс не працює',
      released: 'стрічку відключено вручну',
      someOn: (on, total) => `увімкнено ${on} з ${total}`,
      allOff: 'усі стрічки вимкнені',
      unreachable: 'немає зв’язку',
      screenColor: 'повторює колір екрана',
    },
    hint: {
      title: 'LED Strip працює далі',
      body: 'Застосунок у треї: стрічка й нічник керуються як і раніше. Вийти можна через меню іконки.',
    },
  },
  en: {
    openWindow: 'Open window',
    turnOn: 'Turn strip on',
    turnOff: 'Turn strip off',
    turnOnAll: 'Turn all strips on',
    turnOffAll: 'Turn all strips off',
    nightLightSync: 'Sync with Night light',
    screenColor: 'Screen color',
    stripN: (n) => `Strip ${n}`,
    startWithWindows: 'Start with Windows',
    quit: 'Quit',
    tooltip: {
      on: 'strip is on',
      off: 'strip is off',
      connecting: 'no connection to the strip',
      noDevice: 'no strip added',
      serviceDown: 'service is not running',
      released: 'strip disconnected by you',
      someOn: (on, total) => `${on} of ${total} on`,
      allOff: 'all strips are off',
      unreachable: 'no connection',
      screenColor: 'follows the screen color',
    },
    hint: {
      title: 'LED Strip keeps running',
      body: 'The app is in the tray: the strip and Night light work as before. Quit from the icon’s menu.',
    },
  },
}
