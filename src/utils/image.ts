import { clamp } from 'es-toolkit'

export interface CropBox {
  height: number
  width: number
  x: number
  y: number
}

/**
 * 剪裁截图，返回 PNG 的 base64，超出画面的坐标会被限制在边界内
 */
export async function cropCapture(capture: Invoke.PickCapture, box: CropBox): Promise<string> {
  const x = clamp(Math.round(box.x), 0, Math.max(capture.width - 1, 0))
  const y = clamp(Math.round(box.y), 0, Math.max(capture.height - 1, 0))
  const width = clamp(Math.round(box.width), 1, Math.max(capture.width - x, 1))
  const height = clamp(Math.round(box.height), 1, Math.max(capture.height - y, 1))
  const image = new Image()

  image.src = capture.image
  await image.decode()

  const canvas = document.createElement('canvas')

  canvas.width = width
  canvas.height = height

  const context = canvas.getContext('2d')

  if (!context) {
    throw new Error('无法创建画布')
  }

  context.drawImage(image, x, y, width, height, 0, 0, width, height)

  const blob = await new Promise<Blob | null>(resolve => {
    canvas.toBlob(resolve, 'image/png')
  })

  if (!blob) {
    throw new Error('无法生成截图图片')
  }

  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()))
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''

  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }

  return btoa(binary)
}
