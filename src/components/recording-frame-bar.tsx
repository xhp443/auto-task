'use client'

import { cn } from 'cn'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { Spinner } from '@/components/ui/spinner'

interface RecordingFrameBarProps {
  className?: string
  disabled?: boolean
  frameCount: number
  frameIndex: number
  loading?: boolean
  onSelect: (index: number) => void
}

/**
 * 录屏帧切换条：支持逐帧按钮和滑块定位
 */
export function RecordingFrameBar({ className, disabled = false, frameCount, frameIndex, loading = false, onSelect }: RecordingFrameBarProps) {
  if (frameCount <= 0) return null

  const lastIndex = Math.max(frameCount - 1, 0)

  return (
    <div className={cn('relative mx-auto flex w-full max-w-xl items-center gap-4', className)}>
      <div className="flex h-full grow items-center gap-2">
        <Button
          aria-label="上一帧"
          disabled={disabled || frameIndex <= 0}
          size="icon-sm"
          variant="secondary"
          onClick={() => {
            onSelect(frameIndex - 1)
          }}
        >
          <ChevronLeftIcon />
        </Button>
        <div className="flex h-[calc(100%-2px)] grow items-center rounded-md bg-secondary px-2.5">
          <Slider
            aria-label="录屏帧"
            className="**:data-[slot=slider-track]:bg-background"
            disabled={disabled || frameCount <= 1}
            max={lastIndex}
            min={0}
            step={1}
            value={[frameIndex]}
            onValueChange={value => {
              onSelect((value as number[])[0])
            }}
          />
        </div>
        <Button
          aria-label="下一帧"
          disabled={disabled || frameIndex >= lastIndex}
          size="icon-sm"
          variant="secondary"
          onClick={() => {
            onSelect(frameIndex + 1)
          }}
        >
          <ChevronRightIcon />
        </Button>
      </div>

      <span className="shrink-0 font-mono text-xs text-muted-foreground select-none">
        {String(frameIndex + 1).padStart(String(frameCount).length, '0')} / {frameCount} 帧
      </span>

      {loading && <Spinner className="absolute -right-7" />}
    </div>
  )
}
