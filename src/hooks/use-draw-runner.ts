import type { ScriptLogEntry, ScriptLogStream } from './use-script-runner'
import type { UnlistenFn } from '@tauri-apps/api/event'

import React from 'react'

import { listen } from '@tauri-apps/api/event'
import { noop } from 'es-toolkit'
import { useImmer } from 'use-immer'

import { createRunId, listPickWindows, pickDrawImages, pickDrawOnnx, startDraw, stopDraw } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

import { describeExit, MAX_SCRIPT_LOGS } from './use-script-runner'

export type DrawColor = [number, number, number]

export interface DrawColorMatch {
  color: DrawColor
  /** 颜色相似度阈值 0~1，1 表示每个通道完全相同 */
  threshold: number
}

export type DrawMode = 'color' | 'onnx' | 'template' | 'text'

interface ExitPayload {
  code: null | number
  id: string
}

interface OutputPayload {
  id: string
  line: string
  stream: Exclude<ScriptLogStream, 'system'>
}

const EVENT_OUTPUT = 'draw://output'
const EVENT_EXIT = 'draw://exit'

/**
 * 选择文件并启动测试绘制，离开页面时停止
 */
export function useDrawRunner() {
  const [running, setRunning] = React.useState(false)
  const [windows, setWindows] = React.useState<Invoke.PickWindow[]>([])

  const [logs, setLogs] = useImmer<ScriptLogEntry[]>([])

  const sequence = React.useRef(0)
  const runIdRef = React.useRef<null | string>(null)
  const mountedRef = React.useRef(true)
  const lastRunRef = React.useRef<null | { colorMatch?: DrawColorMatch; mode: DrawMode; paths: string[]; pattern?: string }>(null)

  const append = React.useCallback(
    (stream: ScriptLogStream, text: string) => {
      sequence.current += 1

      const entry: ScriptLogEntry = { id: sequence.current, stream, text }

      setLogs(draft => {
        draft.push(entry)

        if (draft.length > MAX_SCRIPT_LOGS) {
          draft.splice(0, draft.length - MAX_SCRIPT_LOGS)
        }
      })
    },
    [setLogs]
  )

  React.useEffect(() => {
    mountedRef.current = true

    return () => {
      mountedRef.current = false

      if (runIdRef.current && isTauriRuntime()) {
        void stopDraw().catch(noop)
      }
    }
  }, [])

  React.useEffect(() => {
    if (!isTauriRuntime()) return

    const disposers: Promise<UnlistenFn>[] = [
      listen<OutputPayload>(EVENT_OUTPUT, event => {
        if (event.payload.id !== runIdRef.current) return

        append(event.payload.stream, event.payload.line)
      }),
      listen<ExitPayload>(EVENT_EXIT, event => {
        if (event.payload.id !== runIdRef.current) return

        setRunning(false)
        append('system', describeExit(event.payload.code))
      })
    ]

    return () => {
      for (const disposer of disposers) {
        void disposer.then(off => off())
      }
    }
  }, [append])

  const refreshWindows = React.useCallback(async () => {
    if (!isTauriRuntime()) return

    try {
      setWindows(await listPickWindows())
    } catch (error) {
      append('stderr', String(error))
    }
  }, [append])

  React.useEffect(() => {
    if (!isTauriRuntime()) return

    void listPickWindows().then(setWindows).catch(noop)
  }, [])

  const run = React.useCallback(
    async (mode: DrawMode, paths: string[], pattern?: string, target?: null | number, colorMatch?: DrawColorMatch) => {
      if (!isTauriRuntime()) {
        append('system', '测试绘制只能在桌面端运行')
        return
      }

      const id = createRunId()
      const label =
        mode === 'text'
          ? `文字 /${pattern ?? ''}/`
          : mode === 'color'
            ? `颜色 (${colorMatch?.color.join(', ') ?? ''})，阈值 ${colorMatch?.threshold ?? 1}`
            : paths.map(fileName).join('、')

      lastRunRef.current = { colorMatch, mode, paths, pattern }
      runIdRef.current = id
      setLogs([])
      setRunning(true)
      append('system', `开始绘制：${label}`)

      try {
        await startDraw(id, mode, paths, pattern, target, colorMatch?.color, colorMatch?.threshold)

        if (!mountedRef.current && runIdRef.current === id) {
          await stopDraw()
        }
      } catch (error) {
        if (runIdRef.current === id) {
          setRunning(false)
        }
        append('stderr', String(error))
      }
    },
    [append, setLogs]
  )

  const restart = React.useCallback(
    async (target?: null | number) => {
      const last = lastRunRef.current

      if (!last || !isTauriRuntime()) return

      await run(last.mode, last.paths, last.pattern, target, last.colorMatch)
    },
    [run]
  )

  const pickOnnx = React.useCallback(
    async (target?: null | number) => {
      if (!isTauriRuntime()) return

      try {
        const path = await pickDrawOnnx()

        if (path) {
          await run('onnx', [path], undefined, target)
        }
      } catch (error) {
        append('stderr', String(error))
      }
    },
    [append, run]
  )

  const pickTemplates = React.useCallback(
    async (target?: null | number) => {
      if (!isTauriRuntime()) return

      try {
        const paths = await pickDrawImages()

        if (paths.length > 0) {
          await run('template', paths, undefined, target)
        }
      } catch (error) {
        append('stderr', String(error))
      }
    },
    [append, run]
  )

  const matchText = React.useCallback(
    async (pattern: string, target?: null | number) => {
      const trimmed = pattern.trim()

      if (!trimmed) {
        append('stderr', '匹配文字不能为空')
        return
      }

      try {
        new RegExp(trimmed)
      } catch (error) {
        append('stderr', `正则表达式无效：${String(error)}`)
        return
      }

      await run('text', [], trimmed, target)
    },
    [append, run]
  )

  const matchColor = React.useCallback(
    async (color: DrawColor, threshold: number, target?: null | number) => {
      if (!(threshold >= 0 && threshold <= 1)) {
        append('stderr', '颜色阈值必须在 0~1 之间')
        return
      }

      await run('color', [], undefined, target, { color, threshold })
    },
    [append, run]
  )

  const stop = React.useCallback(async () => {
    if (!runIdRef.current || !isTauriRuntime()) return

    try {
      await stopDraw()
    } catch (error) {
      append('stderr', String(error))
    }
  }, [append])

  const clear = React.useCallback(() => {
    setLogs([])
  }, [setLogs])

  return {
    clear,
    logs,
    matchColor,
    matchText,
    pickOnnx,
    pickTemplates,
    refreshWindows,
    restart,
    running,
    stop,
    windows
  }
}

function fileName(path: string) {
  return path.split(/[\\/]/).pop() ?? path
}
