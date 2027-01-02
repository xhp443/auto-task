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
import { cropCapture } from '@/utils/image'
import { ocrImage } from '@/utils/invoke'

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
 * 截图选取弹窗：选择某个窗口，截图或录屏后在画面上取点、框选、取色或框选识别文字。
 */
export function PickDialog({ mode, source = 'pick', trigger, onPicked }: PickDialogProps) {
  const [open, setOpen] = React.useState(false)
  const [recognizing, setRecognizing] = React.useState(false)

  const captureState = usePickCapture({ open, source })

  // 递增后让还没返回的识别结果失效，避免关闭弹窗后仍回填内容
  const recognizeRequestRef = React.useRef(0)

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
  const busy = captureState.capturing || recordingBusy || recognizing
  const stageBusy = busy || captureState.frameLoading

  const handleOpenChange = (next: boolean) => {
    if (next) {
      captureState.reset()
      recorder.reset()
    } else {
      recognizeRequestRef.current += 1
      setRecognizing(false)
      captureState.stop()
      recorder.cancel()
    }

    setOpen(next)
  }

  const recognize = (capture: Invoke.PickCapture, result: PickResult) => {
    recognizeRequestRef.current += 1

    const request = recognizeRequestRef.current

    setRecognizing(true)

    void cropCapture(capture, {
      height: result.height,
      width: result.width,
      x: result.x - capture.originX,
      y: result.y - capture.originY
    })
      .then(image => ocrImage(image))
      .then(lines => {
        if (recognizeRequestRef.current !== request) return

        const text = lines.join(' ').trim()

        if (!text) {
          toast.warning('未识别到文字')
          return
        }

        onPicked({ ...result, text })
        handleOpenChange(false)
      })
      .catch(error => {
        if (recognizeRequestRef.current !== request) return

        toast.error(String(error))
      })
      .finally(() => {
        if (recognizeRequestRef.current !== request) return

        setRecognizing(false)
      })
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

    if (mode === 'ocr' && capture) {
      recognize(capture, picked)
      return
    }

    onPicked(picked)
    handleOpenChange(false)
  }

  let notice: string | undefined

  if (recognizing) {
    notice = '正在识别文字…'
  } else if (recorder.starting) {
    notice = '正在准备录屏…'
  } else if (recorder.stopping) {
    notice = '正在停止录屏…'
  } else if (recorder.armed) {
    notice = `按 ${recorder.shortcut ?? '快捷键'} 开始录屏`
  } else if (recorder.recording) {
    notice = '正在录屏，再按快捷键或点击「停止录屏」结束'
  } else if (mode === 'ocr') {
    notice = '拖拽框选要识别的文字'
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={trigger} />

      <DialogContent className="flex size-full max-w-none! flex-col rounded-none" showCloseButton={false}>
        <DialogHeader className="flex-row items-center gap-2">
          <DialogTitle className="sr-only">选择截图</DialogTitle>
          <DialogDescription className="sr-only">选择要截取的画面，截图或录屏后点击、框选、取色或框选识别文字</DialogDescription>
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
