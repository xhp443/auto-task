import type React from 'react'

import { clamp, isPlainObject } from 'es-toolkit'

export interface Point {
  x: number
  y: number
}

export interface RegionBox {
  height: number
  width: number
  x: number
  y: number
}

export interface RegionConfig extends RegionBox {
  name: string
  selected: boolean
}

export type RegionPatch = Partial<RegionBox> & {
  name?: string
  selected?: boolean
}

export interface ScreenshotRegion extends RegionBox {
  id: number
  name: string
  selected: boolean
}

/**
 * 剪裁截图，把超出边界的坐标限制在边界内
 */
export function clampBox(box: RegionBox, width: number, height: number): RegionBox {
  const x = clamp(Math.round(box.x), 0, Math.max(width - 1, 0))
  const y = clamp(Math.round(box.y), 0, Math.max(height - 1, 0))

  return {
    height: clamp(Math.round(box.height), 1, Math.max(height - y, 1)),
    width: clamp(Math.round(box.width), 1, Math.max(width - x, 1)),
    x,
    y
  }
}

/**
 * 剪裁截图
 */
export async function cropCapture(capture: Invoke.PickCapture, region: RegionBox): Promise<string> {
  const box = clampBox(region, capture.width, capture.height)
  const image = new Image()

  image.src = capture.image
  await image.decode()

  const canvas = document.createElement('canvas')

  canvas.width = box.width
  canvas.height = box.height

  const context = canvas.getContext('2d')

  if (!context) {
    throw new Error('无法创建画布')
  }

  context.drawImage(image, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height)

  const blob = await new Promise<Blob | null>(resolve => {
    canvas.toBlob(resolve, 'image/png')
  })

  if (!blob) {
    throw new Error('无法生成截图图片')
  }

  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()))
}

/**
 * 拖拽区域
 */
export function dragBounds(start: Point, current: Point) {
  return {
    height: Math.abs(current.y - start.y),
    width: Math.abs(current.x - start.x),
    x: Math.min(start.x, current.x),
    y: Math.min(start.y, current.y)
  }
}

/**
 * 获取鼠标位置
 */
export function imagePoint(
  event: React.MouseEvent<SVGSVGElement> | React.PointerEvent<SVGSVGElement>,
  width: number,
  height: number,
  clampOutside = false
): null | Point {
  const matrix = event.currentTarget.getScreenCTM()

  if (!matrix || width <= 0 || height <= 0) return null

  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  const inside = point.x >= 0 && point.x <= width && point.y >= 0 && point.y <= height

  if (!inside && !clampOutside) return null

  return {
    x: clamp(point.x, 0, width),
    y: clamp(point.y, 0, height)
  }
}

/**
 * 合并路径
 */
export function joinPath(folder: string, fileName: string) {
  const separator = folder.includes('\\') ? '\\' : '/'

  return `${folder.replace(/[\\/]+$/, '')}${separator}${fileName}`
}

/**
 * 解析导入的区域配置
 */
export function parseRegionConfig(text: string): RegionConfig[] {
  let data: unknown

  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('区域配置不是有效的 JSON')
  }

  const rawList = Array.isArray(data) ? data : isPlainObject(data) && Array.isArray(data.regions) ? data.regions : null

  if (!rawList) {
    throw new Error('区域配置格式无效')
  }

  return rawList.map((item, index) => {
    if (!isPlainObject(item)) {
      throw new Error(`第 ${index + 1} 个区域格式无效`)
    }

    const name = typeof item.name === 'string' ? item.name : ''
    const x = readNumber(item.x, index, 'X')
    const y = readNumber(item.y, index, 'Y')
    const width = readNumber(item.width, index, '宽度')
    const height = readNumber(item.height, index, '高度')

    if (x < 0 || y < 0 || width <= 0 || height <= 0) {
      throw new Error(`第 ${index + 1} 个区域的坐标或尺寸无效`)
    }

    return {
      height,
      name,
      selected: typeof item.selected === 'boolean' ? item.selected : true,
      width,
      x,
      y
    }
  })
}

/**
 * 创建 PNG 文件名
 */
export function pngFileName(name: string) {
  const cleaned = Array.from(name.trim(), char => (char.charCodeAt(0) < 32 || '<>:"/\\|?*'.includes(char) ? '_' : char))
    .join('')
    .replace(/[. ]+$/g, '')

  const base = cleaned || 'screenshot'

  return /\.png$/i.test(base) ? base : `${base}.png`
}

/**
 * 从拖拽区域创建截图区域
 */
export function regionFromDrag(start: Point, end: Point): null | RegionBox {
  const left = Math.floor(Math.min(start.x, end.x))
  const top = Math.floor(Math.min(start.y, end.y))
  const right = Math.ceil(Math.max(start.x, end.x))
  const bottom = Math.ceil(Math.max(start.y, end.y))
  const width = right - left
  const height = bottom - top

  if (width < 1 || height < 1) return null

  return {
    height,
    width,
    x: left,
    y: top
  }
}

/**
 * 序列化区域配置为 JSON
 */
export function serializeRegionConfig(regions: ScreenshotRegion[]) {
  return JSON.stringify(
    {
      version: 1,
      regions: regions.map(region => ({
        height: region.height,
        name: region.name,
        selected: region.selected !== false,
        width: region.width,
        x: region.x,
        y: region.y
      }))
    },
    null,
    2
  )
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''

  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }

  return btoa(binary)
}

function readNumber(value: unknown, index: number, label: string) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`第 ${index + 1} 个区域的 ${label} 无效`)
  }

  return value
}
