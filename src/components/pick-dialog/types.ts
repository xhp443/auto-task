export interface PickDrag {
  capture: Invoke.PickCapture
  currentX: number
  currentY: number
  startX: number
  startY: number
}

export type PickMode = 'color' | 'point' | 'region'

export interface PickResult {
  /** 指定颜色模式下取到的 RGB 颜色 */
  color?: [number, number, number]
  height: number
  imageHeight: number
  imageWidth: number
  /** 截图左上角在屏幕上的物理横坐标 */
  originX: number
  /** 截图左上角在屏幕上的物理纵坐标 */
  originY: number
  width: number
  /** 屏幕物理坐标 */
  x: number
  /** 屏幕物理坐标 */
  y: number
}
