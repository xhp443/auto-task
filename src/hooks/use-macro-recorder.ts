import React from 'react'

import { listen } from '@tauri-apps/api/event'
import { noop, pick } from 'es-toolkit'
import { toast } from 'sonner'
import { useImmer } from 'use-immer'
import { useShallow } from 'zustand/shallow'

import { useLocalStore } from '@/store/local'
import { fileMetadata, listPickWindows, startMacroPlayback, startMacroRecording, stopMacroPlayback, stopMacroRecording } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

const EVENT_STARTED = 'macro://started'
const EVENT_RECORDED = 'macro://recorded'
const EVENT_CANCELLED = 'macro://cancelled'
const EVENT_FAILED = 'macro://failed'
const EVENT_PLAY_STARTED = 'macro://play-started'
const EVENT_PLAYED = 'macro://played'
const EVENT_PLAY_CANCELLED = 'macro://play-cancelled'
const EVENT_PLAY_FAILED = 'macro://play-failed'

export interface MacroSource {
  handle: null | number
  label: string
}

const SCREEN_SOURCE: MacroSource = { handle: null, label: '全屏画面（录制时会隐藏应用窗口）' }

/** 回放状态 */
interface PlayState {
  /** 等待快捷键开始回放 */
  armed: boolean
  info: Invoke.MacroStartInfo | null
  /** 正在回放 */
  playing: boolean
  /** 正在准备回放 */
  starting: boolean
  /** 正在停止回放 */
  stopping: boolean
}

/** 录制状态 */
interface RecordState {
  /** 等待快捷键开始录制 */
  armed: boolean
  info: Invoke.MacroStartInfo | null
  /** 正在录制 */
  recording: boolean
  /** 正在准备录制 */
  starting: boolean
  /** 正在停止录制 */
  stopping: boolean
}

interface WindowsState {
  list: Invoke.PickWindow[]
  loaded: boolean
  loading: boolean
}

const IDLE_RECORD: RecordState = { armed: false, info: null, recording: false, starting: false, stopping: false }
const IDLE_PLAY: PlayState = { armed: false, info: null, playing: false, starting: false, stopping: false }

/**
 * 键鼠与画面录制：开始后同时录制屏幕帧和键鼠事件，停止后返回可编辑的事件列表。
 */
export function useMacroRecorder() {
  const [windowsState, updateWindows] = useImmer<WindowsState>({ list: [], loaded: false, loading: false })
  const [recordState, updateRecord] = useImmer<RecordState>(IDLE_RECORD)
  const [playState, updatePlay] = useImmer<PlayState>(IDLE_PLAY)

  const activeRef = React.useRef(false)
  const playActiveRef = React.useRef(false)
  const toastIdRef = React.useRef<number | string | undefined>(undefined)

  const {
    recorder,
    setRecorderEvents: setEvents,
    setRecorderResult: setResult
  } = useLocalStore(useShallow(state => pick(state, ['recorder', 'setRecorderEvents', 'setRecorderResult'])))
  const { events, result } = recorder

  const sources = React.useMemo<MacroSource[]>(
    () => [SCREEN_SOURCE, ...windowsState.list.map(window => ({ handle: window.handle, label: window.title }))],
    [windowsState.list]
  )

  // 录制视频放在临时目录里，退出或下次启动会被清理，视频没了就丢掉这份录制结果
  React.useEffect(() => {
    if (!isTauriRuntime() || !result) return

    let cancelled = false

    fileMetadata(result.video.path)
      .then(metadata => {
        if (cancelled || metadata) return

        setResult(null)
      })
      .catch(noop)

    return () => {
      cancelled = true
    }
  }, [result, setResult])

  const dismissToast = React.useCallback(() => {
    if (toastIdRef.current === undefined) return

    toast.dismiss(toastIdRef.current)
    toastIdRef.current = undefined
  }, [])

  const refreshWindows = React.useCallback(async () => {
    if (!isTauriRuntime()) return

    updateWindows(draft => {
      draft.loading = true
    })

    try {
      const list = await listPickWindows()

      updateWindows(draft => {
        draft.list = list
        draft.loaded = true
        draft.loading = false
      })
    } catch (error) {
      updateWindows(draft => {
        draft.loading = false
      })
      toast.error(String(error))
    }
  }, [updateWindows])

  React.useEffect(() => {
    if (!isTauriRuntime()) return

    let cancelled = false

    listPickWindows()
      .then(list => {
        if (cancelled) return

        updateWindows(draft => {
          draft.list = list
          draft.loaded = true
        })
      })
      .catch(noop)

    return () => {
      cancelled = true
    }
  }, [updateWindows])

  React.useEffect(() => {
    if (!isTauriRuntime()) return

    const resetActive = () => {
      activeRef.current = false
      dismissToast()
      updateRecord(IDLE_RECORD)
    }

    const resetPlay = () => {
      playActiveRef.current = false
      dismissToast()
      updatePlay(IDLE_PLAY)
    }

    const disposers = [
      listen(EVENT_STARTED, () => {
        if (!activeRef.current) return

        dismissToast()
        updateRecord(draft => {
          draft.armed = false
          draft.starting = false
          draft.recording = true
          draft.stopping = false
        })
        toastIdRef.current = toast.info(`正在录制，再按快捷键或点击停止结束`, { duration: Infinity })
      }),
      listen<Invoke.MacroRecording>(EVENT_RECORDED, event => {
        if (!activeRef.current) return

        const next = event.payload

        resetActive()
        setResult(next)
        setEvents(next.events)
        toast.success(`录制完成，共 ${next.events.length} 个操作，视频 ${(next.durationMs / 1000).toFixed(1)} 秒`)
      }),
      listen(EVENT_CANCELLED, () => {
        if (!activeRef.current) return

        resetActive()
      }),
      listen<string>(EVENT_FAILED, event => {
        if (!activeRef.current) return

        resetActive()
        toast.error(event.payload)
      }),
      listen(EVENT_PLAY_STARTED, () => {
        if (!playActiveRef.current) return

        dismissToast()
        updatePlay(draft => {
          draft.armed = false
          draft.starting = false
          draft.playing = true
          draft.stopping = false
        })
        toastIdRef.current = toast.info(`正在回放，再按快捷键或点击停止结束`, { duration: Infinity })
      }),
      listen<Invoke.MacroPlayResult>(EVENT_PLAYED, event => {
        if (!playActiveRef.current) return

        const payload = event.payload

        resetPlay()
        setResult(current =>
          current
            ? {
                ...current,
                durationMs: payload.durationMs,
                video: payload.video
              }
            : null
        )
        toast.success(`回放完成，已录制 ${(payload.durationMs / 1000).toFixed(1)} 秒视频`)
      }),
      listen(EVENT_PLAY_CANCELLED, () => {
        if (!playActiveRef.current) return

        resetPlay()
      }),
      listen<string>(EVENT_PLAY_FAILED, event => {
        if (!playActiveRef.current) return

        resetPlay()
        toast.error(event.payload)
      })
    ]

    return () => {
      for (const disposer of disposers) {
        void disposer.then(off => off())
      }
    }
  }, [dismissToast, setEvents, setResult, updatePlay, updateRecord])

  React.useEffect(() => {
    return () => {
      dismissToast()

      if (activeRef.current) {
        activeRef.current = false

        if (isTauriRuntime()) {
          void stopMacroRecording().catch(noop)
        }
      }

      if (playActiveRef.current) {
        playActiveRef.current = false

        if (isTauriRuntime()) {
          void stopMacroPlayback().catch(noop)
        }
      }
    }
  }, [dismissToast])

  const start = React.useCallback(
    async (target: null | number) => {
      if (!isTauriRuntime()) {
        toast.error('键鼠录制只能在桌面端使用')
        return
      }

      if (activeRef.current) return

      activeRef.current = true
      updateRecord(draft => {
        draft.starting = true
        draft.armed = false
        draft.stopping = false
      })
      setResult(null)
      setEvents([])

      try {
        const nextInfo = await startMacroRecording(target)

        if (!activeRef.current) {
          dismissToast()
          void stopMacroRecording().catch(noop)
          return
        }

        updateRecord(draft => {
          draft.info = nextInfo
          draft.starting = false
          draft.armed = true
        })
        toastIdRef.current = toast.info(`按 ${nextInfo.shortcut} 开始录制`, { duration: Infinity })
      } catch (error) {
        activeRef.current = false
        updateRecord(draft => {
          draft.starting = false
          draft.armed = false
          draft.recording = false
        })
        dismissToast()
        toast.error(String(error))
      }
    },
    [dismissToast, setEvents, setResult, updateRecord]
  )

  const cancel = React.useCallback(async () => {
    if (!activeRef.current || recordState.recording) return

    activeRef.current = false
    dismissToast()
    updateRecord(draft => {
      draft.armed = false
      draft.starting = false
      draft.stopping = false
      draft.info = null
    })

    if (isTauriRuntime()) {
      await stopMacroRecording().catch(noop)
    }
  }, [dismissToast, recordState.recording, updateRecord])

  const stop = React.useCallback(async () => {
    if (!activeRef.current || recordState.stopping) return

    if (recordState.armed) {
      await cancel()
      return
    }

    if (!recordState.recording) return

    updateRecord(draft => {
      draft.stopping = true
    })

    try {
      await stopMacroRecording()
    } catch (error) {
      updateRecord(draft => {
        draft.stopping = false
      })
      toast.error(String(error))
    }
  }, [cancel, recordState.armed, recordState.recording, recordState.stopping, updateRecord])

  const startPlayback = React.useCallback(
    async (target: null | number = null, payload: Invoke.MacroInputEvent[]) => {
      if (!isTauriRuntime()) {
        toast.error('键鼠回放只能在桌面端使用')
        return
      }

      if (playActiveRef.current || activeRef.current) return

      if (payload.length === 0) {
        toast.error('还没有可回放的键鼠操作')
        return
      }

      playActiveRef.current = true
      updatePlay(draft => {
        draft.starting = true
        draft.armed = false
        draft.stopping = false
        draft.playing = false
      })

      try {
        const nextInfo = await startMacroPlayback(target, JSON.stringify(payload))

        if (!playActiveRef.current) {
          dismissToast()
          void stopMacroPlayback().catch(noop)
          return
        }

        updatePlay(draft => {
          draft.info = nextInfo
          draft.starting = false
          draft.armed = true
        })
        toastIdRef.current = toast.info(`按 ${nextInfo.shortcut} 开始回放`, { duration: Infinity })
      } catch (error) {
        playActiveRef.current = false
        updatePlay(draft => {
          draft.starting = false
          draft.armed = false
          draft.playing = false
        })
        dismissToast()
        toast.error(String(error))
      }
    },
    [dismissToast, updatePlay]
  )

  const cancelPlayback = React.useCallback(async () => {
    if (!playActiveRef.current || playState.playing) return

    playActiveRef.current = false
    dismissToast()
    updatePlay(draft => {
      draft.armed = false
      draft.starting = false
      draft.stopping = false
      draft.info = null
    })

    if (isTauriRuntime()) {
      await stopMacroPlayback().catch(noop)
    }
  }, [dismissToast, playState.playing, updatePlay])

  const stopPlayback = React.useCallback(async () => {
    if (!playActiveRef.current || playState.stopping) return

    if (playState.armed) {
      await cancelPlayback()
      return
    }

    if (!playState.playing) return

    updatePlay(draft => {
      draft.stopping = true
    })

    try {
      await stopMacroPlayback()
    } catch (error) {
      updatePlay(draft => {
        draft.stopping = false
      })
      toast.error(String(error))
    }
  }, [cancelPlayback, playState.armed, playState.playing, playState.stopping, updatePlay])

  const reset = React.useCallback(() => {
    setResult(null)
    setEvents([])
  }, [setEvents, setResult])

  return {
    cancel,
    cancelPlayback,
    events,
    play: playState,
    record: recordState,
    refreshWindows,
    reset,
    result,
    setEvents,
    sources,
    start,
    startPlayback,
    stop,
    stopPlayback,
    windows: windowsState
  }
}
