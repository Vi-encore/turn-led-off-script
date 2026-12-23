import type { LedState, StripState } from '@shared/protocol'

export const SAMPLE_ADDRESS = '12:34:56:78:9A:BC'

export function sampleStrip(overrides: Partial<StripState> = {}): StripState {
  return {
    address: SAMPLE_ADDRESS,
    connection: 'connected',
    power: true,
    color: [255, 140, 60],
    brightness: 60,
    group: null,
    ...overrides,
  }
}

/** One connected strip that is on, no groups. */
export function sampleState(overrides: Partial<LedState> = {}): LedState {
  return { strips: [sampleStrip()], groups: [], night_light: { active: false }, stream: null, ...overrides }
}
