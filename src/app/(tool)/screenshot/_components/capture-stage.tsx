'use client'

import type { Point, RegionBox, ScreenshotRegion } from '../_utils/regions'

import React from 'react'

import { cn } from 'cn'
import { noop } from 'es-toolkit'
import { useImmer } from 'use-immer'

import { ImageZoomBadge } from '@/components/image-zoom-badge'
import { useImageZoom } from '@/hooks/use-image-zoom'

import { dragBounds, imagePoint, regionFromDrag } from '../_utils/regions'

interface CaptureStageProps {
  capture: Invoke.PickCapture | null
  capturing: boolean
  error: null | string
  regions: ScreenshotRegion[]
  selectedId: null | number
  onAdd: (box: RegionBox) => void
  onSelect?: (id: null | number) => void
}

interface DragState {
  capture: Invoke.PickCapture
  current: Point
  start: Point
}

/**
 * 截图画面与多区域框选交互
 */
export function CaptureStage({ capture, capturing, error, regions, selectedId, onAdd, onSelect = noop }: CaptureStageProps) {
  const [drag, setDrag] = useImmer<DragState | null>(null)

  const svgRef = React.useRef<React.ComponentRef<'svg'>>(null)

  const zoom = useImageZoom(capture, svgRef)

  const startDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || capturing || !capture) return

    const point = imagePoint(event, capture.width, capture.height)

    if (!point) return

    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ capture, current: point, start: point })
    onSelect(null)
  }

  const moveDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!drag) return

    const point = imagePoint(event, drag.capture.width, drag.capture.height, true)

    if (!point) return

    setDrag(draft => {
      if (!draft) return

      draft.current = point
    })
  }

  const finishDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!drag) return

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }

    setDrag(null)

    if (drag.capture !== capture) return

    const point = imagePoint(event, drag.capture.width, drag.capture.height, true)

    if (!point) return

    const box = regionFromDrag(drag.start, point)

    if (box) {
      onAdd(box)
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

    startDrag(event)
  }

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (zoom.movePan(event)) return

    moveDrag(event)
  }

  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (zoom.endPan(event)) return

    finishDrag(event)
  }

  const handlePointerCancel = (event: React.PointerEvent<SVGSVGElement>) => {
    zoom.endPan(event)
    cancelDrag(event)
  }

  const dragRect = drag?.capture === capture ? dragBounds(drag.start, drag.current) : null
  const fontSize = capture ? Math.max(12, Math.round(capture.width / 120)) : 12

  return (
    <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-md bg-muted p-2">
      {capturing && <p className="shimmer text-sm text-muted-foreground">正在截屏…</p>}
      {!capturing && error && <p className="max-w-md text-center text-sm break-all text-destructive">{error}</p>}
      {!capturing && !error && !capture && <p className="text-sm text-muted-foreground">请选择要截取的画面</p>}
      {!capturing && !error && capture && (
        <svg
          ref={svgRef}
          className="size-full touch-none select-none"
          preserveAspectRatio="xMidYMid meet"
          viewBox={zoom.viewBox}
          onMouseDown={zoom.onMouseDown}
          onPointerCancel={handlePointerCancel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        >
          <image
            className={cn({
              'cursor-crosshair': !zoom.panning,
              'cursor-grabbing': zoom.panning
            })}
            height={capture.height}
            href={capture.image}
            width={capture.width}
          />
          {regions.map(region => {
            const selected = region.id === selectedId
            const labelY = region.y >= fontSize + 4 ? region.y - 14 : region.y + fontSize + 4

            return (
              <g
                key={region.id}
                onPointerDown={event => {
                  if (event.button !== 0) return

                  event.stopPropagation()
                  onSelect(region.id)
                }}
              >
                <rect
                  className={cn('pointer-events-none', selected ? 'fill-primary/25 stroke-primary' : 'fill-primary/10 stroke-primary/70')}
                  height={region.height}
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                  width={region.width}
                  x={region.x}
                  y={region.y}
                />
                {region.name.trim() && (
                  <text
                    className="pointer-events-none"
                    fill="white"
                    fontSize={fontSize}
                    fontWeight={600}
                    paintOrder="stroke"
                    stroke="black"
                    style={{ strokeWidth: Math.max(2, fontSize / 8) }}
                    x={region.x + 8}
                    y={labelY}
                  >
                    {region.name}
                  </text>
                )}
              </g>
            )
          })}
          {dragRect && (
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
