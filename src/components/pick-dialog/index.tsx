'use client'

import type { PickMode, PickResult } from './types'
import type { PickScene } from '@/store/local'

import React from 'react'

import { XIcon } from 'lucide-react'
import { toast } from 'sonner'

import { CaptureToolbar } from '@/components/capture-toolbar'
import { RecordingFrameBar } from '@/components/recording-frame-bar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import { usePickCapture } from '@/hooks/use-pick-capture'
import { usePickRecording } from '@/hooks/use-pick-recording'

import { PickStage } from './pick-stage'

export type { PickResult } from './types'

interface PickDialogProps {
  mode: PickMode
  /** 记住上次选择来源窗口的场景，默认取图弹窗 */
  source?: PickScene
  trigger: React.ReactElement
  onPicked: (result: PickResult) => void
}

/**
 * 截图选取弹窗：选择某个窗口，截图或录屏后在画面上取点、框选或取色。
 */
export function PickDialog({ mode, source = 'pick', trigger, onPicked }: PickDialogProps) {
  const [open, setOpen] = React.useState(false)

  const captureState = usePickCapture({ open, source })

  const recorder = usePickRecording(captureState.sourceHandle, {
    onError: message => {
      captureState.fail(message)
    },
    onRecorded: next => {
      captureState.acceptRecording(next)
      toast.success(`录屏完成，共 ${next.frameCount} 帧`)
    },
    onStart: () => {
      captureState.clearRecording()
    }
  })

  const recordingBusy = recorder.armed || recorder.recording || recorder.starting || recorder.stopping
  const busy = captureState.capturing || recordingBusy
  const stageBusy = busy || captureState.frameLoading

  const handleOpenChange = (next: boolean) => {
    if (next) {
      captureState.reset()
      recorder.reset()
    } else {
      captureState.stop()
      recorder.cancel()
    }

    setOpen(next)
  }

  const handlePick = (result: PickResult) => {
    const capture = captureState.capture
    const picked = capture
      ? {
          ...result,
          imageHeight: capture.height,
          imageWidth: capture.width,
          originX: capture.originX,
          originY: capture.originY
        }
      : result

    onPicked(picked)
    handleOpenChange(false)
  }

  let notice: string | undefined

  if (recorder.starting) {
    notice = '正在准备录屏…'
  } else if (recorder.stopping) {
    notice = '正在停止录屏…'
  } else if (recorder.armed) {
    notice = `按 ${recorder.shortcut ?? '快捷键'} 开始录屏`
  } else if (recorder.recording) {
    notice = '正在录屏，再按快捷键或点击「停止录屏」结束'
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={trigger} />

      <DialogContent className="flex size-full max-w-none! flex-col rounded-none" showCloseButton={false}>
        <DialogHeader className="flex-row items-center gap-2">
          <DialogTitle className="sr-only">选择截图</DialogTitle>
          <DialogDescription className="sr-only">选择要截取的画面，截图或录屏后点击、框选或取色</DialogDescription>
          <CaptureToolbar
            armed={recorder.armed}
            busy={busy}
            className="flex-1"
            recording={recorder.recording}
            selectedSource={captureState.selectedSource}
            sources={captureState.sources}
            starting={recorder.starting}
            stopping={recorder.stopping}
            windowsLoading={captureState.windowsLoading}
            onRefresh={captureState.refresh}
            onSelectSource={captureState.selectSource}
            onToggleRecording={() => {
              recorder.toggle()
            }}
          >
            <DialogClose
              render={
                <Button aria-label="关闭" className="ml-20" size="icon">
                  <XIcon />
                </Button>
              }
            />
          </CaptureToolbar>
        </DialogHeader>

        <Separator />

        <div className="flex min-h-0 grow flex-col gap-2">
          <PickStage
            busy={stageBusy}
            capture={captureState.capture}
            capturing={captureState.capturing}
            error={captureState.error}
            mode={mode}
            notice={notice}
            onPick={handlePick}
          />
          {captureState.recording && (
            <RecordingFrameBar
              disabled={busy}
              frameCount={captureState.recording.frameCount}
              frameIndex={captureState.frameIndex}
              loading={captureState.frameLoading}
              onSelect={captureState.selectFrame}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
