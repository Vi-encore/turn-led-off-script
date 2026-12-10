import type { Messages } from './messages'

export const en: Messages = {
  status: {
    starting: 'Starting the service…',
    restarting: 'Restarting the service…',
    failed: 'The service is not working',
    stopped: 'Service stopped',
    connected: 'Connected',
    noDevice: 'No strip chosen',
    noDeviceHint: 'Find it in the “Device” section',
    disconnected: 'Lost connection to the strip',
    disconnectedHint: 'Trying to reconnect',
    connecting: 'Connecting…',
    reasons: {
      terminated_by_windows: 'Windows terminated the service',
    },
  },
  errors: {
    not_connected: 'The strip is not connected',
    no_device: 'No strip chosen',
    bluetooth_unavailable: 'Bluetooth is off or unavailable',
    timeout: 'The service did not answer in time',
    service_unavailable: 'The service is not running right now',
  },
  unknownError: 'Something went wrong',
  power: 'Power',
  color: 'Color',
  brightness: 'Brightness',
  nightLight: {
    title: 'Sync with Night light',
    now: (active) => `Night light now: ${active === null ? '—' : active ? 'on' : 'off'}`,
  },
  device: {
    title: 'Device',
    notChosen: 'not chosen',
    find: 'Find the strip',
    scanning: 'Searching…',
    scanAgain: 'Search again',
    nothingFound: 'Nothing found. Check that the strip is plugged in, then try again.',
    noName: 'No name',
    chosen: 'chosen',
    choose: 'Choose',
    chooseLabel: (name) => `Choose ${name}`,
  },
  autostart: {
    title: 'Start with Windows',
    hint: 'After you sign in, the app starts in the tray, without a window. It is started by Task Scheduler, so it is not listed in Windows’ Startup apps.',
  },
  popup: {
    openWindow: 'Open window',
  },
  language: {
    title: 'Language',
    system: (current) => `System default (${current})`,
  },
}
