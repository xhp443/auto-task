import type { PickScene } from '@/store/local'

import React from 'react'

import { clamp, pick } from 'es-toolkit'
import { toast } from 'sonner'
import { useShallow } from 'zustand/shallow'

import { useLocalStore } from '@/store/local'
import { capturePick, listPickWindows, pickRecordFrame } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

export interface PickSource {
  handle: number
  label: string
}

interface UsePickCaptureOptions {
  /** 为 false 时暂停加载窗口和截图，默认 true */
  open?: boolean
  /** 记住上次选择的来源窗口的场景，默认取图弹窗 */
  source?: PickScene
}

/**
 * 截图来源与当前截图的状态：加载窗口列表，切换来源或刷新时重新截图，并管理录屏帧的切换。
 */
export function usePickCapture({ open = true, source = 'pick' }: UsePickCaptureOptions) {
  const [windows, setWindows] = React.useState<Invoke.PickWindow[]>([])
  const [windowsLoading, setWindowsLoading] = React.useState(false)
  const [capture, setCapture] = React.useState<Invoke.PickCapture | null>(null)
  const [capturing, setCapturing] = React.useState(false)
  const [error, setError] = React.useState<null | string>(null)
  const [refreshKey, setRefreshKey] = React.useState(0)
  const [recording, setRecording] = React.useState<Invoke.PickRecording | null>(null)
  const [frameIndex, setFrameIndex] = React.useState(0)
  const [frameLoading, setFrameLoading] = React.useState(false)

  const frameRequestRef = React.useRef(0)
  const loadedFrameRef = React.useRef(0)

  const { setWindowHandle: setStoredSourceHandle, windowHandles } = useLocalStore(
    useShallow(state => pick(state, ['setWindowHandle', 'windowHandles']))
  )
  const storedSourceHandle = windowHandles[source]
  // 默认不选中任何来源
  const sourceHandle = typeof storedSourceHandle === 'number' ? storedSourceHandle : undefined

  const sources = React.useMemo<PickSource[]>(() => windows.map(window => ({ handle: window.handle, label: window.title })), [windows])
  const selectedSource = React.useMemo(() => sources.find(source => source.handle === sourceHandle), [sources, sourceHandle])

  const clearRecording = () => {
    frameRequestRef.current += 1
    loadedFrameRef.current = 0
    setRecording(null)
    setFrameIndex(0)
    setFrameLoading(false)
  }

  const clearSelection = () => {
    setStoredSourceHandle(source, null)
    setCapture(null)
    setCapturing(false)
    setError(null)
    clearRecording()
  }

  // 打开时复位：优先恢复上次选中的来源，没有就保持未选中
  const reset = () => {
    const desktop = isTauriRuntime()

    setWindows([])
    setCapture(null)
    setError(desktop ? null : '截图只能在桌面端使用')
    setRefreshKey(0)
    setCapturing(desktop && sourceHandle !== undefined)
    setWindowsLoading(desktop)
    clearRecording()
  }

  const stop = () => {
    setCapturing(false)
  }

  const selectSource = (handle: number) => {
    if (handle === sourceHandle) return

    setCapture(null)
    setCapturing(true)
    setError(null)
    clearRecording()
    setStoredSourceHandle(source, handle)
  }

  const refresh = () => {
    if (sourceHandle === undefined) return

    setCapturing(true)
    setError(null)
    clearRecording()
    setRefreshKey(value => value + 1)
  }

  // 录屏截图走事件回来，不经过上面的 effect
  const accept = (next: Invoke.PickCapture) => {
    setCapturing(false)
    setError(null)
    setCapture(next)
  }

  const acceptRecording = (next: Invoke.PickRecording) => {
    frameRequestRef.current += 1
    loadedFrameRef.current = 0
    setCapturing(false)
    setError(null)
    setRecording(next)
    setFrameIndex(0)
    setFrameLoading(false)
    setCapture({
      hdr: next.hdr,
      height: next.height,
      image: next.image,
      method: next.method,
      originX: next.originX,
      originY: next.originY,
      width: next.width
    })
  }

  const selectFrame = (index: number) => {
    if (!recording) return

    const target = clamp(index, 0, recording.frameCount - 1)

    if (target === frameIndex) return

    frameRequestRef.current += 1

    const request = frameRequestRef.current

    if (target === 0) {
      loadedFrameRef.current = 0
      setFrameIndex(0)
      setFrameLoading(false)
      setError(null)
      setCapture({
        hdr: recording.hdr,
        height: recording.height,
        image: recording.image,
        method: recording.method,
        originX: recording.originX,
        originY: recording.originY,
        width: recording.width
      })

      return
    }

    setFrameIndex(target)
    setFrameLoading(true)

    pickRecordFrame(recording.id, target)
      .then(frame => {
        if (frameRequestRef.current !== request) return

        loadedFrameRef.current = target
        setCapture(frame)
        setError(null)
      })
      .catch(frameError => {
        if (frameRequestRef.current !== request) return

        toast.error(String(frameError))
        setFrameIndex(loadedFrameRef.current)
      })
      .finally(() => {
        if (frameRequestRef.current !== request) return

        setFrameLoading(false)
      })
  }

  const fail = (message: string) => {
    setCapturing(false)
    setCapture(null)
    setError(message)
  }

  const resetOnOpen = React.useEffectEvent((nextOpen: boolean) => {
    if (!nextOpen) {
      setCapturing(false)
      clearRecording()
      return
    }

    const desktop = isTauriRuntime()

    setWindows([])
    setCapture(null)
    setError(desktop ? null : '截图只能在桌面端使用')
    setRefreshKey(0)
    setCapturing(desktop && sourceHandle !== undefined)
    setWindowsLoading(desktop)
    clearRecording()
  })

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    resetOnOpen(open)
  }, [open])

  const onWindowsLoaded = React.useEffectEvent((list: Invoke.PickWindow[]) => {
    setWindows(list)

    // 上次记录的窗口已经不在了，清掉选中让用户重新选
    if (sourceHandle !== undefined && !list.some(window => window.handle === sourceHandle)) {
      clearSelection()
    }
  })

  // 打开时刷新窗口列表
  React.useEffect(() => {
    if (!open || !isTauriRuntime()) return

    let cancelled = false

    listPickWindows()
      .then(list => {
        if (cancelled) return
        onWindowsLoaded(list)
      })
      .catch(listError => {
        if (cancelled) return
        toast.error(String(listError))
      })
      .finally(() => {
        if (cancelled) return
        setWindowsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [open])

  // 打开、切换窗口或点刷新时按设置重新截图
  React.useEffect(() => {
    if (!open || !isTauriRuntime() || sourceHandle === undefined) return

    let cancelled = false

    capturePick(sourceHandle)
      .then(result => {
        if (cancelled) return
        setCapture(result)
        setError(null)
      })
      .catch(captureError => {
        if (cancelled) return
        setCapture(null)
        setError(String(captureError))
      })
      .finally(() => {
        if (cancelled) return
        setCapturing(false)
      })

    return () => {
      cancelled = true
    }
  }, [open, refreshKey, sourceHandle])

  return {
    accept,
    acceptRecording,
    capture,
    capturing,
    clearRecording,
    error,
    fail,
    frameIndex,
    frameLoading,
    recording,
    refresh,
    reset,
    selectedSource,
    selectFrame,
    selectSource,
    sourceHandle,
    sources,
    stop,
    windowsLoading
  }
}
