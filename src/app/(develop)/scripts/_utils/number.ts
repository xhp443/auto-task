import { clamp, round } from 'es-toolkit'

/**
 * 把截图里取到的屏幕像素值整理成比例值（0~1）
 */
export function alignPickedValue(value: number, total: number) {
  const scaled = total > 0 ? value / total : 0

  return alignToStep(clamp(scaled, 0, 1), 0.00001)
}

function alignToStep(value: number, step?: number) {
  if (!step || !Number.isFinite(step) || step <= 0) {
    return value
  }

  const aligned = Math.round(value / step) * step

  return round(aligned, decimalsOf(step))
}

function decimalsOf(step: number) {
  const text = String(step)
  const dot = text.indexOf('.')

  return dot < 0 ? 0 : text.length - dot - 1
}
