'use client'

import type { RegionBox, ScreenshotRegion } from '../_utils/regions'

import { RecordingFrameBar } from '@/components/recording-frame-bar'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

import { CaptureStage } from './capture-stage'

interface PreviewCardProps {
  capture: Invoke.PickCapture | null
  capturing: boolean
  error: null | string
  frameDisabled?: boolean
  frameIndex: number
  frameLoading: boolean
  recording: Invoke.PickRecording | null
  regions: ScreenshotRegion[]
  onAdd: (box: RegionBox) => void
  onSelectFrame: (index: number) => void
}

/**
 * 窗口截图与区域框选预览
 */
export function PreviewCard({
  capture,
  capturing,
  error,
  frameDisabled = false,
  frameIndex,
  frameLoading,
  recording,
  regions,
  onAdd,
  onSelectFrame
}: PreviewCardProps) {
  const captureInfo = capture
    ? `${capture.width}×${capture.height}，来源 ${capture.method.toUpperCase()}${capture.hdr ? '，HDR→SDR' : ''}`
    : '选择上方截图来源后自动截取，也可以开始录屏后切换帧'

  return (
    <Card>
      <CardHeader>
        <CardTitle>窗口截图</CardTitle>
        <CardDescription>{captureInfo}</CardDescription>
      </CardHeader>
      <CardContent className="flex min-h-0 grow flex-col gap-2">
        <CaptureStage capture={capture} capturing={capturing} error={error} regions={regions} selectedId={0} onAdd={onAdd} />
        {recording && (
          <RecordingFrameBar
            disabled={frameDisabled}
            frameCount={recording.frameCount}
            frameIndex={frameIndex}
            loading={frameLoading}
            onSelect={onSelectFrame}
          />
        )}
      </CardContent>
    </Card>
  )
}
