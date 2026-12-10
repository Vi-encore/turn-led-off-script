import type { Messages } from './messages'

export const uk: Messages = {
  status: {
    starting: 'Запускаю сервіс…',
    restarting: 'Сервіс перезапускається…',
    failed: 'Сервіс не працює',
    stopped: 'Сервіс зупинено',
    connected: 'Підключено',
    noDevice: 'Стрічку не вибрано',
    noDeviceHint: 'Знайдіть її в розділі «Пристрій»',
    disconnected: 'Немає зв’язку зі стрічкою',
    disconnectedHint: 'Пробую підключитися знову',
    connecting: 'Підключаюся…',
    reasons: {
      terminated_by_windows: 'Windows завершила сервіс',
    },
  },
  errors: {
    not_connected: 'Стрічка не підключена',
    no_device: 'Стрічку не вибрано',
    bluetooth_unavailable: 'Bluetooth вимкнений або недоступний',
    timeout: 'Сервіс не відповів вчасно',
    service_unavailable: 'Сервіс зараз не працює',
  },
  unknownError: 'Щось пішло не так',
  power: 'Живлення',
  color: 'Колір',
  brightness: 'Яскравість',
  nightLight: {
    title: 'Синхронізація з нічником',
    now: (active) => `Нічник зараз: ${active === null ? '—' : active ? 'увімкнений' : 'вимкнений'}`,
  },
  device: {
    title: 'Пристрій',
    notChosen: 'не вибрано',
    find: 'Знайти стрічку',
    scanning: 'Шукаю…',
    scanAgain: 'Шукати знову',
    nothingFound: 'Нічого не знайдено. Перевірте, чи стрічка під’єднана до живлення, і спробуйте ще раз.',
    noName: 'Без назви',
    chosen: 'вибрана',
    choose: 'Вибрати',
    chooseLabel: (name) => `Вибрати ${name}`,
  },
  autostart: {
    title: 'Запускати з Windows',
    hint: 'Після входу в систему застосунок одразу з’являється в треї, без вікна. Він запускається через Планувальник завдань, тому в списку «Автозавантаження» Windows його не видно.',
  },
  popup: {
    openWindow: 'Відкрити вікно',
  },
  language: {
    title: 'Мова',
    system: (current) => `Як у системі (${current})`,
  },
}
