'use client'

import type { PickDrag, PickMode, PickResult } from './types'

import React from 'react'

import { cn } from 'cn'
import { toast } from 'sonner'
import { useImmer } from 'use-immer'

import { ImageZoomBadge } from '@/components/image-zoom-badge'
import { useImageZoom } from '@/hooks/use-image-zoom'

import { dragBounds, imagePoint, pixelColorAt, pointAt, regionAt } from './geometry'

interface PickStageProps {
  busy: boolean
  capture: Invoke.PickCapture | null
  capturing: boolean
  error: null | string
  mode: PickMode
  notice?: string
  onPick: (result: PickResult) => void
}

/**
 * 截图画面与取点 / 框选 / 取色 / 识别文字交互
 */
export function PickStage({ busy, capture, capturing, error, mode, notice, onPick }: PickStageProps) {
  const [readingColor, setReadingColor] = React.useState(false)

  const [drag, setDrag] = useImmer<null | PickDrag>(null)

  const svgRef = React.useRef<React.ComponentRef<'svg'>>(null)

  const inactive = busy || readingColor
  const clickable = mode === 'point' || mode === 'color'
  const draggable = mode === 'region' || mode === 'ocr'

  const zoom = useImageZoom(capture, svgRef, { panDisabled: inactive })

  const pickPoint = (event: React.MouseEvent<SVGSVGElement>) => {
    if (!capture || inactive) return

    const point = imagePoint(event, capture)

    if (!point) return

    const result = pointAt(capture, point)

    if (mode !== 'color') {
      onPick(result)
      return
    }

    setReadingColor(true)
    pixelColorAt(capture, result.x - capture.originX, result.y - capture.originY)
      .then(color => {
        onPick({ ...result, color })
      })
      .catch(colorError => {
        toast.error(String(colorError))
      })
      .finally(() => {
        setReadingColor(false)
      })
  }

  const startDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || inactive || !capture) return

    const point = imagePoint(event, capture)

    if (!point) return

    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ capture, currentX: point.x, currentY: point.y, startX: point.x, startY: point.y })
  }

  const moveDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!drag) return

    const point = imagePoint(event, drag.capture, true)

    if (!point) return

    setDrag(draft => {
      if (!draft) return

      draft.currentX = point.x
      draft.currentY = point.y
    })
  }

  const finishDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!drag) return

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }

    setDrag(null)

    if (drag.capture !== capture) return

    const point = imagePoint(event, drag.capture, true)

    if (!point) return

    const result = regionAt(drag.capture, { x: drag.startX, y: drag.startY }, point)

    if (result) {
      onPick(result)
    }
  }

  const cancelDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!drag) return

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }

    setDrag(null)
  }

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (zoom.startPan(event)) return

    if (draggable) {
      startDrag(event)
    }
  }

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (zoom.movePan(event)) return

    if (draggable) {
      moveDrag(event)
    }
  }

  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (zoom.endPan(event)) return

    if (draggable) {
      finishDrag(event)
    }
  }

  const handlePointerCancel = (event: React.PointerEvent<SVGSVGElement>) => {
    zoom.endPan(event)
    cancelDrag(event)
  }

  const dragRect = drag?.capture === capture ? dragBounds(drag) : null

  return (
    <div className="relative flex min-h-0 flex-1 items-center justify-center rounded-md bg-muted p-2">
      {notice && capture && (
        <p className="absolute top-3 left-1/2 z-10 w-max max-w-9/10 -translate-x-1/2 rounded-md bg-background/90 px-3 py-1.5 text-center text-sm text-muted-foreground shadow-sm">
          {notice}
        </p>
      )}
      {capturing && <p className="shimmer text-sm text-muted-foreground">正在截屏…</p>}
      {!capturing && error && <p className="max-w-md text-center text-sm break-all text-destructive">{error}</p>}
      {!capturing && !error && !capture && <p className="max-w-md text-center text-sm text-muted-foreground">{notice ?? '请选择要截取的画面'}</p>}
      {!capturing && !error && capture && (
        <svg
          ref={svgRef}
          className="size-full touch-none select-none"
          preserveAspectRatio="xMidYMid meet"
          viewBox={zoom.viewBox}
          onClick={clickable ? pickPoint : undefined}
          onMouseDown={zoom.onMouseDown}
          onPointerCancel={handlePointerCancel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        >
          <image
            className={cn({
              'cursor-crosshair': !inactive && !zoom.panning,
              'cursor-grabbing': zoom.panning
            })}
            height={capture.height}
            href={capture.image}
            width={capture.width}
          />
          {draggable && dragRect && (
            <rect
              className="pointer-events-none fill-primary/20 stroke-primary"
              height={dragRect.height}
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
              width={dragRect.width}
              x={dragRect.x}
              y={dragRect.y}
            />
          )}
        </svg>
      )}
      <ImageZoomBadge scale={zoom.view.scale} onReset={zoom.reset} />
    </div>
  )
}
