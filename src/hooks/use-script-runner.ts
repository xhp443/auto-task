import type { UnlistenFn } from '@tauri-apps/api/event'

import React from 'react'

import { listen } from '@tauri-apps/api/event'
import { noop } from 'es-toolkit'
import { useImmer } from 'use-immer'

import { createRunId, runTask as invokeRunTask, runTemplate as invokeRunTemplate, runScript, stopScript } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

export interface ScriptLogEntry {
  id: number
  stream: ScriptLogStream
  text: string
}

export type ScriptLogStream = 'stderr' | 'stdout' | 'system'

interface ExitPayload {
  code: null | number
  runId: string
}

interface OutputPayload {
  line: string
  runId: string
  stream: Exclude<ScriptLogStream, 'system'>
}

const EVENT_OUTPUT = 'script://output'
const EVENT_EXIT = 'script://exit'

/** 输出面板只保留最近的若干行，避免长跑脚本把内存吃满 */
export const MAX_SCRIPT_LOGS = 500

export function describeExit(code: null | number) {
  if (code === null) return '已停止'
  if (code === 0) return '运行结束'

  return `异常退出（退出码 ${code}）`
}

/**
 * 运行 / 停止编辑器里的脚本，并收集它的输出
 */
export function useScriptRunner() {
  const [running, setRunning] = React.useState(false)

  const [logs, setLogs] = useImmer<ScriptLogEntry[]>([])

  const sequence = React.useRef(0)
  const runIdRef = React.useRef<null | string>(null)
  const mountedRef = React.useRef(true)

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

      const runId = runIdRef.current

      if (runId && isTauriRuntime()) {
        void stopScript(runId).catch(noop)
      }
    }
  }, [])

  React.useEffect(() => {
    if (!isTauriRuntime()) return

    const disposers: Promise<UnlistenFn>[] = [
      listen<OutputPayload>(EVENT_OUTPUT, event => {
        if (event.payload.runId !== runIdRef.current) return

        append(event.payload.stream, event.payload.line)
      }),
      listen<ExitPayload>(EVENT_EXIT, event => {
        if (event.payload.runId !== runIdRef.current) return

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

  const start = React.useCallback(
    async (action: (runId: string) => Promise<void>) => {
      if (!isTauriRuntime()) {
        append('system', '脚本只能在桌面端运行')
        return
      }

      const runId = createRunId()

      runIdRef.current = runId
      setLogs([])
      setRunning(true)
      append('system', '开始运行')

      try {
        await action(runId)

        // 命令返回时脚本可能刚启动完成，若页面已离开则补一次停止
        if (!mountedRef.current) {
          await stopScript(runId)
        }
      } catch (error) {
        setRunning(false)
        append('stderr', String(error))
      }
    },
    [append, setLogs]
  )

  const run = React.useCallback((code: string) => start(runId => runScript(code, runId)), [start])

  const runTask = React.useCallback((id: number) => start(runId => invokeRunTask(id, runId)), [start])

  const runTemplate = React.useCallback((path: string, code: string) => start(runId => invokeRunTemplate(path, code, runId)), [start])

  const stop = React.useCallback(async () => {
    const runId = runIdRef.current

    if (!runId) return

    try {
      await stopScript(runId)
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
    run,
    running,
    runTask,
    runTemplate,
    stop
  }
}
