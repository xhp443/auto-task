'use client'

import { SaveIcon } from 'lucide-react'
import { toast } from 'sonner'

import { CaptureToolbar } from '@/components/capture-toolbar'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { usePickCapture } from '@/hooks/use-pick-capture'
import { usePickRecording } from '@/hooks/use-pick-recording'

import { PreviewCard } from './_components/preview-card'
import { RegionCard } from './_components/region-card'
import { useScreenshotRegions } from './_hooks/use-screenshot-regions'

export default function Page() {
  const captureState = usePickCapture({ source: 'screenshot' })
  const recorder = usePickRecording(captureState.sourceHandle, {
    onError: captureState.fail,
    onStart: captureState.clearRecording,
    onRecorded: next => {
      captureState.acceptRecording(next)
      toast.success(`录屏完成，共 ${next.frameCount} 帧，当前画面 ${next.width}×${next.height}`)
    }
  })
  const regions = useScreenshotRegions(captureState.capture)

  const recordingBusy = recorder.armed || recorder.recording || recorder.starting || recorder.stopping
  const busy = captureState.capturing || recordingBusy || regions.saving

  const selectSource = (handle: number) => {
    if (handle === captureState.sourceHandle) return

    regions.clearRegions()
    captureState.selectSource(handle)
  }

  return (
    <div className="flex h-full flex-col gap-4">
      <Card className="shrink-0">
        <CardHeader>
          <CardTitle>截图来源</CardTitle>
          <CardDescription>选择窗口时只截取该窗口客户区</CardDescription>
          <CardAction>
            <Button
              className="ml-20"
              disabled={busy || captureState.frameLoading || captureState.capture === null || regions.selectedRegions.length === 0}
              onClick={() => {
                void regions.saveRegions()
              }}
            >
              <SaveIcon /> 保存截图
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <CaptureToolbar
            armed={recorder.armed}
            busy={busy}
            className="**:data-[slot=input-group]:max-w-xl"
            recording={recorder.recording}
            selectedSource={captureState.selectedSource}
            sources={captureState.sources}
            starting={recorder.starting}
            stopping={recorder.stopping}
            windowsLoading={captureState.windowsLoading}
            onRefresh={captureState.refresh}
            onSelectSource={selectSource}
            onToggleRecording={() => {
              recorder.toggle()
            }}
          />
        </CardContent>
      </Card>

      <Separator />

      <div className="grid h-full min-h-0 grid-cols-[20rem_1fr] gap-4">
        <RegionCard
          capture={captureState.capture}
          regions={regions.regions}
          saving={regions.saving}
          onClear={regions.clearRegions}
          onExport={() => {
            void regions.exportRegions()
          }}
          onImport={() => {
            void regions.importRegions()
          }}
          onRemove={regions.removeRegion}
          onUpdate={regions.updateRegion}
        />
        <PreviewCard
          capture={captureState.capture}
          capturing={captureState.capturing}
          error={captureState.error}
          frameDisabled={busy}
          frameIndex={captureState.frameIndex}
          frameLoading={captureState.frameLoading}
          recording={captureState.recording}
          regions={regions.selectedRegions}
          onAdd={regions.addRegion}
          onSelectFrame={captureState.selectFrame}
        />
      </div>
    </div>
  )
}
