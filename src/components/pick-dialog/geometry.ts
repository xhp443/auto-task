import type { PickDrag, PickResult } from './types'
import type React from 'react'

import { clamp } from 'es-toolkit'

export interface PickPoint {
  x: number
  y: number
}

export function dragBounds(drag: PickDrag) {
  return {
    height: Math.abs(drag.currentY - drag.startY),
    width: Math.abs(drag.currentX - drag.startX),
    x: Math.min(drag.startX, drag.currentX),
    y: Math.min(drag.startY, drag.currentY)
  }
}

/**
 * 把指针事件换算成截图内的连续像素坐标
 *
 * 截图用 SVG 的 viewBox + preserveAspectRatio 居中缩放，逆变换自带留白偏移，画面区域与交互区域始终一致。
 */
export function imagePoint(
  event: React.MouseEvent<SVGSVGElement> | React.PointerEvent<SVGSVGElement>,
  capture: Invoke.PickCapture,
  clampOutside = false
): null | PickPoint {
  const matrix = event.currentTarget.getScreenCTM()

  if (!matrix || capture.width <= 0 || capture.height <= 0) return null

  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  const inside = point.x >= 0 && point.x <= capture.width && point.y >= 0 && point.y <= capture.height

  if (!inside && !clampOutside) return null

  return {
    x: clamp(point.x, 0, capture.width),
    y: clamp(point.y, 0, capture.height)
  }
}

/**
 * 读取画面中某个像素的 RGB 颜色
 */
export async function pixelColorAt(capture: Invoke.PickCapture, imageX: number, imageY: number): Promise<[number, number, number]> {
  const image = new Image()

  image.src = capture.image
  await image.decode()

  const canvas = document.createElement('canvas')

  canvas.width = 1
  canvas.height = 1

  const context = canvas.getContext('2d', { willReadFrequently: true })

  if (!context) {
    throw new Error('无法创建取色画布')
  }

  context.drawImage(image, imageX, imageY, 1, 1, 0, 0, 1, 1)

  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data

  return [red, green, blue]
}

export function pointAt(capture: Invoke.PickCapture, imagePoint: PickPoint): PickResult {
  const imageX = clamp(Math.floor(imagePoint.x), 0, capture.width - 1)
  const imageY = clamp(Math.floor(imagePoint.y), 0, capture.height - 1)

  return {
    height: 0,
    imageHeight: capture.height,
    imageWidth: capture.width,
    originX: capture.originX,
    originY: capture.originY,
    width: 0,
    x: capture.originX + imageX,
    y: capture.originY + imageY
  }
}

export function regionAt(capture: Invoke.PickCapture, start: PickPoint, end: PickPoint): null | PickResult {
  const left = clamp(Math.floor(Math.min(start.x, end.x)), 0, capture.width)
  const top = clamp(Math.floor(Math.min(start.y, end.y)), 0, capture.height)
  const right = clamp(Math.ceil(Math.max(start.x, end.x)), 0, capture.width)
  const bottom = clamp(Math.ceil(Math.max(start.y, end.y)), 0, capture.height)
  const width = right - left
  const height = bottom - top

  if (width < 1 || height < 1) return null

  return {
    height,
    imageHeight: capture.height,
    imageWidth: capture.width,
    originX: capture.originX,
    originY: capture.originY,
    width,
    x: capture.originX + left,
    y: capture.originY + top
  }
}
