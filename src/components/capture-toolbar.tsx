'use client'

import type { PickSource } from '@/hooks/use-pick-capture'
import type { ReactNode } from 'react'

import { cn } from 'cn'
import { KeyboardIcon, RefreshCwIcon, SquareIcon, VideoIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from '@/components/ui/combobox'
import { Spinner } from '@/components/ui/spinner'

interface CaptureToolbarProps {
  armed: boolean
  busy: boolean
  children?: ReactNode
  className?: string
  recording: boolean
  selectedSource: PickSource | undefined
  sources: PickSource[]
  starting: boolean
  stopping: boolean
  windowsLoading: boolean
  onRefresh: () => void
  onSelectSource: (handle: number) => void
  onToggleRecording: () => void
}

/**
 * 截图工具栏：选择窗口或全屏、刷新截屏、准备录屏并按快捷键开始 / 停止，并支持追加操作按钮
 */
export function CaptureToolbar({
  armed,
  busy,
  children,
  className,
  recording,
  selectedSource,
  sources,
  starting,
  stopping,
  windowsLoading,
  onRefresh,
  onSelectSource,
  onToggleRecording
}: CaptureToolbarProps) {
  const recordingPending = starting || stopping
  const recordingButtonDisabled = recordingPending || !selectedSource || (!recording && !armed && busy)
  const recordingLabel = starting ? '正在准备录屏…' : stopping ? '正在停止录屏…' : recording ? '停止录屏' : armed ? '等待快捷键开始' : '开始录屏'

  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Combobox<PickSource>
        itemToStringLabel={source => source.label}
        itemToStringValue={source => String(source.handle)}
        items={sources}
        value={selectedSource ?? null}
        onValueChange={value => {
          if (!value || value.handle === selectedSource?.handle) return
          onSelectSource(value.handle)
        }}
      >
        <ComboboxInput
          className="w-full *:data-[slot=input-group-control]:truncate"
          disabled={busy}
          placeholder={windowsLoading ? '正在加载窗口…' : '选择要截取的画面'}
        />
        <ComboboxContent>
          <ComboboxEmpty>没有匹配的窗口</ComboboxEmpty>
          <ComboboxList>
            {(source: PickSource) => (
              <ComboboxItem key={source.handle} value={source}>
                {source.label}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>

      <Button disabled={busy || !selectedSource} onClick={onRefresh}>
        <RefreshCwIcon /> 刷新截屏
      </Button>

      <Button
        disabled={recordingButtonDisabled}
        title={armed ? '点击取消等待' : undefined}
        variant={recording ? 'destructive' : 'secondary'}
        onClick={() => {
          onToggleRecording()
        }}
      >
        {recordingPending ? <Spinner /> : recording ? <SquareIcon /> : armed ? <KeyboardIcon /> : <VideoIcon />}
        {recordingLabel}
      </Button>

      {children}
    </div>
  )
}
