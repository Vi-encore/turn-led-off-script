import type { LedState } from '@shared/protocol'

export function sampleState(overrides: Partial<LedState> = {}): LedState {
  return {
    address: '12:34:56:78:9A:BC',
    connection: 'connected',
    power: true,
    color: [255, 140, 60],
    brightness: 60,
    night_light: { active: false, sync: true },
    ...overrides,
  }
}
