import React from 'react'

import { listen } from '@tauri-apps/api/event'
import { toast } from 'sonner'

import { cancelPick, startPickRecording, stopPickRecording } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

/** 按快捷键后实际开始录屏 */
const EVENT_STARTED = 'pick://recording-started'
/** 录屏完成，载荷与 `src-tauri/src/picker.rs` 的 `PickRecording` 一致 */
const EVENT_RECORDED = 'pick://recorded'
/** 录屏被取消 */
const EVENT_CANCELLED = 'pick://cancelled'
/** 录屏出错 */
const EVENT_FAILED = 'pick://failed'

interface PickRecordingOptions {
  onError: (message: string) => void
  onRecorded: (recording: Invoke.PickRecording) => void
  onStart?: () => void
}

/**
 * 录屏：点击后先等待快捷键开始，第一次按下开始录屏，再次按下停止并返回录屏帧信息。
 */
export function usePickRecording(sourceHandle: number | undefined, options: PickRecordingOptions) {
  const [armed, setArmed] = React.useState(false)
  const [starting, setStarting] = React.useState(false)
  const [recording, setRecording] = React.useState(false)
  const [shortcut, setShortcut] = React.useState<null | string>(null)
  const [stopping, setStopping] = React.useState(false)

  // 后端可能正在等待开始或录屏（启动中、等待快捷键、录屏中或等待停止结果）
  const activeRef = React.useRef(false)
  const shortcutRef = React.useRef<null | string>(null)
  const startedRef = React.useRef(false)
  const toastIdRef = React.useRef<number | string | undefined>(undefined)

  const onRecordedEvent = React.useEffectEvent(options.onRecorded)
  const onErrorEvent = React.useEffectEvent(options.onError)
  const onStartEvent = React.useEffectEvent(() => {
    options.onStart?.()
  })

  const dismissToast = () => {
    if (toastIdRef.current === undefined) return

    toast.dismiss(toastIdRef.current)
    toastIdRef.current = undefined
  }

  const clearState = () => {
    dismissToast()
    activeRef.current = false
    shortcutRef.current = null
    startedRef.current = false
    setArmed(false)
    setStarting(false)
    setRecording(false)
    setShortcut(null)
    setStopping(false)
  }

  const reset = () => {
    clearState()
  }

  const cancel = () => {
    dismissToast()

    const shouldCancel = activeRef.current

    activeRef.current = false
    shortcutRef.current = null
    startedRef.current = false
    setArmed(false)
    setStarting(false)
    setRecording(false)
    setShortcut(null)
    setStopping(false)

    if (!shouldCancel || !isTauriRuntime()) return

    void cancelPick().catch(cancelError => {
      toast.error(String(cancelError))
    })
  }

  const start = async () => {
    if (!isTauriRuntime()) {
      toast.error('录屏只能在桌面端使用')

      return
    }

    if (sourceHandle === undefined) {
      toast.error('请先选择要录制的画面')

      return
    }

    if (activeRef.current) return

    activeRef.current = true
    startedRef.current = false
    setStarting(true)
    toastIdRef.current = toast.info('正在准备录屏…', { duration: Infinity })

    try {
      const label = await startPickRecording(sourceHandle)

      if (!activeRef.current) {
        dismissToast()
        void cancelPick()

        return
      }

      shortcutRef.current = label
      setShortcut(label)
      setStarting(false)

      if (startedRef.current) {
        dismissToast()
        toastIdRef.current = toast.info(`正在录屏，再按 ${label} 结束`, { duration: Infinity })

        return
      }

      setArmed(true)
      dismissToast()
      toastIdRef.current = toast.info(`按 ${label} 开始录屏`, { duration: Infinity })
    } catch (startError) {
      activeRef.current = false
      startedRef.current = false
      shortcutRef.current = null
      setArmed(false)
      setStarting(false)
      setRecording(false)
      setShortcut(null)
      dismissToast()

      const message = String(startError)

      toast.error(message)
    }
  }

  const stop = async () => {
    if (!recording || stopping) return

    setStopping(true)

    try {
      await stopPickRecording()
    } catch (stopError) {
      setStopping(false)
      toast.error(String(stopError))
    }
  }

  const toggle = () => {
    if (recording) {
      void stop()
    } else if (armed) {
      cancel()
    } else if (!starting && !stopping) {
      void start()
    }
  }

  // 录屏事件是全局事件，只有当前打开的弹窗 / 页面接收结果
  React.useEffect(() => {
    if (!isTauriRuntime()) return

    const resetRecording = () => {
      dismissToast()
      activeRef.current = false
      shortcutRef.current = null
      startedRef.current = false
      setArmed(false)
      setStarting(false)
      setRecording(false)
      setShortcut(null)
      setStopping(false)
    }

    const disposers = [
      listen(EVENT_STARTED, () => {
        if (!activeRef.current) return

        startedRef.current = true
        onStartEvent()
        dismissToast()
        setArmed(false)
        setStarting(false)
        setRecording(true)
        setStopping(false)
        toastIdRef.current = toast.info(`正在录屏，再按 ${shortcutRef.current ?? '快捷键'} 结束`, { duration: Infinity })
      }),
      listen<Invoke.PickRecording>(EVENT_RECORDED, event => {
        if (!activeRef.current) return

        resetRecording()
        onRecordedEvent(event.payload)
      }),
      listen(EVENT_CANCELLED, () => {
        if (!activeRef.current) return

        resetRecording()
      }),
      listen<string>(EVENT_FAILED, event => {
        if (!activeRef.current) return

        resetRecording()
        onErrorEvent(event.payload)
        toast.error(event.payload)
      })
    ]

    return () => {
      for (const disposer of disposers) {
        void disposer.then(off => off())
      }
    }
  }, [])

  // 组件卸载时取消还没结束的录屏
  React.useEffect(() => {
    return () => {
      dismissToast()

      if (!activeRef.current) return

      activeRef.current = false

      if (isTauriRuntime()) {
        void cancelPick()
      }
    }
  }, [])

  return {
    armed,
    cancel,
    recording,
    reset,
    shortcut,
    starting,
    stop,
    stopping,
    toggle
  }
}
