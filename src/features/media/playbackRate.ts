export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const

export type PlaybackRate = (typeof PLAYBACK_RATES)[number]

export const PLAYBACK_RATE_OPTIONS = PLAYBACK_RATES.map(rate => ({
  value: String(rate),
  label: rate + '×',
}))

export function isPlaybackRate(value: number): value is PlaybackRate {
  return PLAYBACK_RATES.some(rate => rate === value)
}
