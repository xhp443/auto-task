import { clamp } from 'es-toolkit'

export type RGB = [number, number, number]

export function clampChannel(value: number) {
  return Number.isFinite(value) ? clamp(Math.round(value), 0, 255) : 0
}

export function hexToRgb(value: string): RGB {
  return [clampChannel(parseInt(value.slice(1, 3), 16)), clampChannel(parseInt(value.slice(3, 5), 16)), clampChannel(parseInt(value.slice(5, 7), 16))]
}

export function rgbToHex(channels: readonly number[]) {
  return `#${[0, 1, 2]
    .map(index =>
      clampChannel(channels[index] ?? 0)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`
}
