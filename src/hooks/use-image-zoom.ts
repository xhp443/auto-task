import React from 'react'

import { clamp } from 'es-toolkit'

export interface ImagePoint {
  x: number
  y: number
}

export interface ImageView {
  scale: number
  x: number
  y: number
}

interface PanState {
  key: string
  pointerId: number
  startClientX: number
  startClientY: number
  startView: ImageView
  unitsPerPixelX: number
  unitsPerPixelY: number
}

interface ViewState extends ImageView {
  key: string
}

const DEFAULT_VIEW: ImageView = { scale: 1, x: 0, y: 0 }
const MAX_SCALE = 32
const MIN_SCALE = 1
const ZOOM_SENSITIVITY = 0.0015

interface UseImageZoomOptions {
  /** 禁用中键拖动平移 */
  panDisabled?: boolean
}

/**
 * 截图画面的滚轮缩放与中键拖动平移；画面尺寸或原点变化时重置缩放。
 */
export function useImageZoom(
  capture: Invoke.PickCapture | null,
  svgRef: React.RefObject<null | SVGSVGElement>,
  { panDisabled = false }: UseImageZoomOptions = {}
) {
  const [viewState, setViewState] = React.useState<ViewState>({ key: '', ...DEFAULT_VIEW })
  const [pan, setPan] = React.useState<null | PanState>(null)

  const key = capture ? `${capture.width}:${capture.height}:${capture.originX}:${capture.originY}` : ''
  const view = viewState.key === key ? viewState : DEFAULT_VIEW

  const updateView = (next: ((current: ImageView) => ImageView) | ImageView) => {
    if (!capture) return

    setViewState(current => {
      const base = current.key === key ? current : DEFAULT_VIEW
      const resolved = typeof next === 'function' ? next(base) : next

      return {
        key,
        ...clampView(resolved, capture.width, capture.height)
      }
    })
  }

  const handleWheel = React.useEffectEvent((event: WheelEvent) => {
    if (!capture || capture.width <= 0 || capture.height <= 0) return

    event.preventDefault()

    const matrix = svgRef.current?.getScreenCTM()

    if (!matrix) return

    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1)
    const factor = Math.exp(-delta * ZOOM_SENSITIVITY)
    const anchor = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())

    updateView(current => zoomView(current, capture.width, capture.height, anchor, factor))
  })

  React.useEffect(() => {
    const svg = svgRef.current

    if (!svg || !capture) return

    const listener = (event: WheelEvent) => {
      handleWheel(event)
    }

    svg.addEventListener('wheel', listener, { passive: false })

    return () => {
      svg.removeEventListener('wheel', listener)
    }
  }, [capture, svgRef])

  const startPan = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button !== 1 || panDisabled || !capture || view.scale <= 1) return false

    const matrix = event.currentTarget.getScreenCTM()

    if (!matrix || matrix.a === 0 || matrix.d === 0) return false

    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setPan({
      key,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startView: { scale: view.scale, x: view.x, y: view.y },
      unitsPerPixelX: 1 / Math.abs(matrix.a),
      unitsPerPixelY: 1 / Math.abs(matrix.d)
    })

    return true
  }

  const movePan = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!pan) return false
    if (event.pointerId !== pan.pointerId) return false
    if (pan.key !== key) return true

    updateView({
      scale: pan.startView.scale,
      x: pan.startView.x - (event.clientX - pan.startClientX) * pan.unitsPerPixelX,
      y: pan.startView.y - (event.clientY - pan.startClientY) * pan.unitsPerPixelY
    })

    return true
  }

  const endPan = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!pan) return false
    if (event.pointerId !== pan.pointerId) return false

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }

    setPan(null)

    return true
  }

  const onMouseDown = (event: React.MouseEvent<SVGSVGElement>) => {
    if (event.button === 1) {
      event.preventDefault()
    }
  }

  const viewBox = capture ? `${view.x} ${view.y} ${capture.width / view.scale} ${capture.height / view.scale}` : ''

  return {
    endPan,
    movePan,
    panning: pan !== null,
    startPan,
    view,
    viewBox,
    onMouseDown,
    reset: () => {
      updateView(DEFAULT_VIEW)
    }
  }
}

function clampView(view: ImageView, width: number, height: number): ImageView {
  const scale = clamp(view.scale, MIN_SCALE, MAX_SCALE)

  return {
    scale,
    x: clamp(view.x, 0, Math.max(width - width / scale, 0)),
    y: clamp(view.y, 0, Math.max(height - height / scale, 0))
  }
}

function zoomView(view: ImageView, width: number, height: number, anchor: ImagePoint, factor: number): ImageView {
  const scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE)

  if (scale === view.scale) {
    return view
  }

  const ratioX = clamp((anchor.x - view.x) / (width / view.scale), 0, 1)
  const ratioY = clamp((anchor.y - view.y) / (height / view.scale), 0, 1)

  return clampView(
    {
      scale,
      x: anchor.x - ratioX * (width / scale),
      y: anchor.y - ratioY * (height / scale)
    },
    width,
    height
  )
}
