'use client'

import type { EventPatch } from './_components/event-row'
import type { MacroSource } from '@/hooks/use-macro-recorder'

import React from 'react'

import { convertFileSrc } from '@tauri-apps/api/core'
import { noop, pick } from 'es-toolkit'
import { FileCode2Icon, KeyboardIcon, MousePointerClickIcon, PlayIcon, RefreshCwIcon, SquareIcon, Trash2Icon, VideoIcon } from 'lucide-react'
import { toast } from 'sonner'
import { useShallow } from 'zustand/shallow'

import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from '@/components/ui/combobox'
import { useMacroRecorder } from '@/hooks/use-macro-recorder'
import { useLocalStore } from '@/store/local'
import { saveTemplate } from '@/utils/invoke'
import { DEFAULT_PICK_SHORTCUT, fetchSettings } from '@/utils/settings'
import { isTauriRuntime } from '@/utils/tauri'

import { EventTable } from './_components/event-table'
import { buildMacroScript } from './_utils/script'

export default function Page() {
  const [currentMs, setCurrentMs] = React.useState(0)
  const [shortcut, setShortcut] = React.useState(DEFAULT_PICK_SHORTCUT)

  const videoRef = React.useRef<React.ComponentRef<'video'>>(null)

  const recorder = useMacroRecorder()

  // 没缓存或缓存失效时默认全屏画面
  const { setWindowHandle, windowHandles } = useLocalStore(useShallow(state => pick(state, ['setWindowHandle', 'windowHandles'])))
  const source = windowHandles.recorder

  React.useEffect(() => {
    void fetchSettings()
      .then(settings => {
        setShortcut(settings.pickShortcut)
      })
      .catch(noop)
  }, [])

  // 缓存的窗口已经不存在了就清掉，回到全屏画面
  React.useEffect(() => {
    if (!recorder.windows.loaded || source === null) return
    if (recorder.sources.some(item => item.handle === source)) return

    setWindowHandle('recorder', null)
  }, [recorder.sources, recorder.windows.loaded, setWindowHandle, source])

  const busy = recorder.record.starting || recorder.record.stopping || recorder.play.starting || recorder.play.stopping
  const locked = recorder.record.armed || recorder.record.recording || recorder.play.armed || recorder.play.playing || busy

  const selectedSource = React.useMemo(() => recorder.sources.find(item => item.handle === source), [recorder.sources, source])

  const activeIndex = React.useMemo(() => {
    let index: null | number = null

    for (let position = 0; position < recorder.events.length; position += 1) {
      if (recorder.events[position].timeMs <= currentMs) {
        index = position
      } else {
        break
      }
    }

    return index
  }, [currentMs, recorder.events])

  const previewEvent = (index: number) => {
    const event = recorder.events[index]

    if (!event || !recorder.result) return

    const video = videoRef.current

    if (video) {
      video.currentTime = Math.max(0, event.timeMs) / 1000
    }

    setCurrentMs(event.timeMs)
  }

  const updateEvent = (index: number, patch: EventPatch) => {
    recorder.setEvents(current => {
      const target = current[index]

      if (!target) return current

      const delta = typeof patch.timeMs === 'number' ? patch.timeMs - target.timeMs : 0

      return current.map((event, currentIndex) => {
        if (currentIndex < index) return event
        if (currentIndex === index) return { ...event, ...patch }
        if (delta === 0) return event

        // 改动某个操作的时间时，后面的操作整体平移同样的差数
        return { ...event, timeMs: Math.max(0, event.timeMs + delta) }
      })
    })
  }

  const removeEvent = (index: number) => {
    recorder.setEvents(current => current.filter((_, currentIndex) => currentIndex !== index))
  }

  const insertEvent = (index: number) => {
    const current = recorder.events[index]
    const next = recorder.events[index + 1]
    const timeMs = current && next ? Math.round((current.timeMs + next.timeMs) / 2) : (current?.timeMs ?? 0) + 100

    recorder.setEvents(events => {
      const result = [...events]
      result.splice(index + 1, 0, createDefaultEvent(timeMs))
      return result
    })
  }

  const moveEvent = (index: number, offset: -1 | 1) => {
    const target = index + offset

    if (target < 0 || target >= recorder.events.length) return

    recorder.setEvents(current => {
      const next = [...current]
      const [item] = next.splice(index, 1)
      next.splice(target, 0, item)
      return next
    })
  }

  const exportScript = async () => {
    if (!recorder.result || recorder.events.length === 0) {
      toast.error('还没有可导出的键鼠操作')
      return
    }

    if (!isTauriRuntime()) {
      toast.error('脚本导出只能在桌面端使用')
      return
    }

    const windowTitle = selectedSource && selectedSource.handle !== null ? selectedSource.label : '全屏画面'
    const code = buildMacroScript(recorder.events, recorder.result)
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
    const name = `macro_${stamp}`

    try {
      const saved = await saveTemplate(null, name, `由键鼠录制导出（画面：${windowTitle}）`, code)

      toast.success(`已保存模板：${saved.name}`)
    } catch (error) {
      toast.error(String(error))
    }
  }

  const clearEvents = () => {
    recorder.setEvents([])
  }

  const duration = recorder.result?.durationMs ?? 0
  const videoSrc = recorder.result ? convertFileSrc(recorder.result.video.path) : null

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>键鼠录制</CardTitle>
          <CardDescription>
            点击开始后按快捷键开始录制或回放，再次按下或点击停止结束；录制与回放都会同时保存屏幕画面，全屏时会隐藏应用窗口
          </CardDescription>
          <CardAction>
            {recorder.play.playing ? (
              <Button
                disabled={recorder.play.stopping}
                variant="destructive"
                onClick={() => {
                  void recorder.stopPlayback()
                }}
              >
                <SquareIcon /> {recorder.play.stopping ? '正在停止回放…' : '停止回放'}
              </Button>
            ) : recorder.record.recording ? (
              <Button
                disabled={recorder.record.stopping}
                variant="destructive"
                onClick={() => {
                  void recorder.stop()
                }}
              >
                <SquareIcon /> {recorder.record.stopping ? '正在停止…' : '停止录制'}
              </Button>
            ) : recorder.play.armed ? (
              <Button
                disabled={busy}
                title="点击取消等待"
                variant="secondary"
                onClick={() => {
                  void recorder.cancelPlayback()
                }}
              >
                <KeyboardIcon /> 等待快捷键开始回放
              </Button>
            ) : recorder.record.armed ? (
              <Button
                disabled={busy}
                title="点击取消等待"
                variant="secondary"
                onClick={() => {
                  void recorder.cancel()
                }}
              >
                <KeyboardIcon /> 等待快捷键开始
              </Button>
            ) : (
              <div className="flex gap-2">
                <Button
                  disabled={busy}
                  onClick={() => {
                    setCurrentMs(0)
                    void recorder.start(source)
                  }}
                >
                  <VideoIcon /> {recorder.record.starting ? '正在准备…' : '开始录制'}
                </Button>
                <Button
                  disabled={busy || recorder.events.length === 0 || !recorder.result}
                  variant="secondary"
                  onClick={() => {
                    void recorder.startPlayback(source, recorder.events)
                  }}
                >
                  <PlayIcon /> {recorder.play.starting ? '正在准备…' : '开始回放'}
                </Button>
              </div>
            )}
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Combobox<MacroSource>
            itemToStringLabel={item => item.label}
            itemToStringValue={item => String(item.handle ?? 'screen')}
            items={recorder.sources}
            value={selectedSource ?? null}
            onValueChange={value => {
              if (!value || locked) return

              setWindowHandle('recorder', value.handle)
            }}
          >
            <ComboboxInput
              className="w-full max-w-xl *:data-[slot=input-group-control]:truncate"
              disabled={locked}
              placeholder={recorder.windows.loading || !recorder.windows.loaded ? '正在加载窗口…' : '选择要录制的画面'}
            />
            <ComboboxContent>
              <ComboboxEmpty>没有匹配的窗口</ComboboxEmpty>
              <ComboboxList>
                {(item: MacroSource) => (
                  <ComboboxItem key={item.handle ?? 'screen'} value={item}>
                    {item.label}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
          <Button
            disabled={locked || recorder.windows.loading}
            variant="secondary"
            onClick={() => {
              void recorder.refreshWindows()
            }}
          >
            <RefreshCwIcon /> 刷新窗口
          </Button>
          {recorder.record.armed && <span className="text-sm text-muted-foreground">按 {recorder.record.info?.shortcut ?? shortcut} 开始录制</span>}
          {recorder.record.recording && (
            <span className="text-sm text-muted-foreground">录制中，按 {recorder.record.info?.shortcut ?? shortcut} 或点击停止结束</span>
          )}
          {recorder.play.armed && <span className="text-sm text-muted-foreground">按 {recorder.play.info?.shortcut ?? shortcut} 开始回放</span>}
          {recorder.play.playing && (
            <span className="text-sm text-muted-foreground">回放中，按 {recorder.play.info?.shortcut ?? shortcut} 或点击停止结束</span>
          )}
        </CardContent>
      </Card>

      <div className="grid min-h-0 flex-1 grid-cols-2 gap-4">
        <Card className="flex min-h-0 flex-col">
          <CardHeader>
            <CardTitle>录制画面</CardTitle>
            <CardDescription>
              {recorder.play.playing
                ? '正在回放键鼠操作并录制画面…'
                : recorder.play.armed
                  ? `按 ${recorder.play.info?.shortcut ?? shortcut} 开始回放`
                  : recorder.result
                    ? `${recorder.result.video.width}×${recorder.result.video.height}，${recorder.result.video.fps} FPS，${(duration / 1000).toFixed(2)} 秒`
                    : recorder.record.recording
                      ? '正在录制画面与键鼠操作…'
                      : recorder.record.armed
                        ? `按 ${recorder.record.info?.shortcut ?? shortcut} 开始录制画面与键鼠操作`
                        : '点击开始录制后会在这里显示录制视频'}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
            <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-md bg-muted p-2">
              {recorder.play.playing ? (
                <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
                  <PlayIcon className="size-8" />
                  <span>{recorder.play.stopping ? '正在停止回放…' : '正在回放键鼠操作，结束时保存录制的视频'}</span>
                </div>
              ) : recorder.play.armed ? (
                <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
                  <KeyboardIcon className="size-8" />
                  <span>按 {recorder.play.info?.shortcut ?? shortcut} 开始回放</span>
                </div>
              ) : recorder.record.recording ? (
                <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
                  <MousePointerClickIcon className="size-8" />
                  <span>{recorder.record.stopping ? '正在停止录制…' : '正在录制画面，结束后可查看录制视频'}</span>
                </div>
              ) : recorder.record.armed ? (
                <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
                  <KeyboardIcon className="size-8" />
                  <span>按 {recorder.record.info?.shortcut ?? shortcut} 开始录制</span>
                </div>
              ) : videoSrc ? (
                <video
                  key={videoSrc}
                  ref={videoRef}
                  controls
                  className="max-h-full max-w-full rounded-md"
                  src={videoSrc}
                  onTimeUpdate={event => {
                    setCurrentMs(event.currentTarget.currentTime * 1000)
                  }}
                />
              ) : (
                <p className="text-sm text-muted-foreground">还没有录制结果</p>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="flex min-h-0 flex-col">
          <CardHeader>
            <CardTitle>键鼠操作</CardTitle>
            <CardDescription>共 {recorder.events.length} 个操作。点击某一行可把视频跳到对应时间，行末的加号可在下方插入操作</CardDescription>
            <CardAction>
              <div className="flex gap-2">
                <Button disabled={recorder.events.length === 0} size="sm" variant="secondary" onClick={clearEvents}>
                  <Trash2Icon /> 清空
                </Button>
                <Button disabled={recorder.events.length === 0 || !recorder.result} size="sm" onClick={() => void exportScript()}>
                  <FileCode2Icon /> 导出脚本代码
                </Button>
              </div>
            </CardAction>
          </CardHeader>
          <CardContent className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
            {recorder.events.length === 0 ? (
              <p className="flex flex-1 items-center justify-center text-center text-sm text-muted-foreground">
                {recorder.result ? '没有录到键鼠操作' : '录制完成后可在这里编辑键鼠操作'}
              </p>
            ) : (
              <EventTable
                activeIndex={activeIndex}
                events={recorder.events}
                onChange={updateEvent}
                onInsert={insertEvent}
                onMove={moveEvent}
                onRemove={removeEvent}
                onSelect={previewEvent}
              />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function createDefaultEvent(timeMs: number): Invoke.MacroInputEvent {
  return {
    button: null,
    extended: false,
    key: 'space',
    kind: 'keyDown',
    timeMs,
    wheel: null,
    x: null,
    y: null
  }
}
