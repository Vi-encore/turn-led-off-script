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
  nightLightSync: string
  startWithWindows: string
  quit: string
  tooltip: {
    on: string
    off: string
    connecting: string
    noDevice: string
    serviceDown: string
  }
  hint: { title: string; body: string }
}

export const TRAY_TEXT: Record<Language, TrayText> = {
  uk: {
    openWindow: 'Відкрити вікно',
    turnOn: 'Увімкнути стрічку',
    turnOff: 'Вимкнути стрічку',
    nightLightSync: 'Синхронізація з нічником',
    startWithWindows: 'Запускати з Windows',
    quit: 'Вийти',
    tooltip: {
      on: 'стрічка увімкнена',
      off: 'стрічка вимкнена',
      connecting: 'немає зв’язку зі стрічкою',
      noDevice: 'стрічку не вибрано',
      serviceDown: 'сервіс не працює',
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
    nightLightSync: 'Sync with Night light',
    startWithWindows: 'Start with Windows',
    quit: 'Quit',
    tooltip: {
      on: 'strip is on',
      off: 'strip is off',
      connecting: 'no connection to the strip',
      noDevice: 'no strip chosen',
      serviceDown: 'service is not running',
    },
    hint: {
      title: 'LED Strip keeps running',
      body: 'The app is in the tray: the strip and Night light work as before. Quit from the icon’s menu.',
    },
  },
}
