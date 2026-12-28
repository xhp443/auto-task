import type { ScriptLogEntry, ScriptLogStream } from './use-script-runner'
import type { UnlistenFn } from '@tauri-apps/api/event'

import React from 'react'

import { listen } from '@tauri-apps/api/event'
import { useImmer } from 'use-immer'

import { createRunId, runTask as invokeRunTask, stopScript } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

import { describeExit, MAX_SCRIPT_LOGS } from './use-script-runner'

export interface TaskRun {
  id: string
  logs: ScriptLogEntry[]
  running: boolean
  startedAt: number
  taskId: number
  title: string
}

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

export type TaskRunsState = ReturnType<typeof useTaskRunsState>

export const TaskRunsContext = React.createContext<null | TaskRunsState>(null)

/**
 * 读取全局任务运行状态；需要在根布局的 TaskRunsProvider 内使用
 */
export function useTaskRuns() {
  const context = React.useContext(TaskRunsContext)

  if (!context) {
    throw new Error('useTaskRuns 必须在 TaskRunsProvider 内使用')
  }

  return context
}

/**
 * 管理多个并行运行的任务，并收集每次运行的输出
 */
export function useTaskRunsState() {
  const [activeRunId, setActiveRunId] = React.useState<null | string>(null)

  const [runs, setRuns] = useImmer<TaskRun[]>([])

  const sequence = React.useRef(0)

  const append = React.useCallback(
    (runId: string, stream: ScriptLogStream, text: string) => {
      sequence.current += 1

      const entry: ScriptLogEntry = { id: sequence.current, stream, text }

      setRuns(draft => {
        const run = draft.find(item => item.id === runId)

        if (!run) return

        run.logs.push(entry)

        if (run.logs.length > MAX_SCRIPT_LOGS) {
          run.logs.splice(0, run.logs.length - MAX_SCRIPT_LOGS)
        }
      })
    },
    [setRuns]
  )

  React.useEffect(() => {
    if (!isTauriRuntime()) return

    const disposers: Promise<UnlistenFn>[] = [
      listen<OutputPayload>(EVENT_OUTPUT, event => {
        append(event.payload.runId, event.payload.stream, event.payload.line)
      }),
      listen<ExitPayload>(EVENT_EXIT, event => {
        const { code, runId } = event.payload

        append(runId, 'system', describeExit(code))
        setRuns(draft => {
          const run = draft.find(item => item.id === runId)

          if (run) {
            run.running = false
          }
        })
      })
    ]

    return () => {
      for (const disposer of disposers) {
        void disposer.then(off => off())
      }
    }
  }, [append, setRuns])

  const startTask = React.useCallback(
    async (task: Pick<Invoke.SavedTask, 'id' | 'title'>, values?: Record<string, unknown>) => {
      if (!isTauriRuntime()) return null

      const runId = createRunId()

      setRuns(draft => {
        draft.unshift({ id: runId, logs: [], running: true, startedAt: Date.now(), taskId: task.id, title: task.title })
      })
      setActiveRunId(runId)
      append(runId, 'system', '开始运行')

      try {
        await invokeRunTask(task.id, runId, values)
      } catch (error) {
        append(runId, 'stderr', String(error))
        setRuns(draft => {
          const run = draft.find(item => item.id === runId)

          if (run) {
            run.running = false
          }
        })
      }

      return runId
    },
    [append, setRuns]
  )

  const stopRun = React.useCallback(
    async (runId: string) => {
      if (!isTauriRuntime()) return

      try {
        await stopScript(runId)
      } catch (error) {
        append(runId, 'stderr', String(error))
      }
    },
    [append]
  )

  const clearRun = React.useCallback(
    (runId: string) => {
      setRuns(draft => {
        const run = draft.find(item => item.id === runId)

        if (run) {
          run.logs = []
        }
      })
    },
    [setRuns]
  )

  return {
    activeRunId,
    clearRun,
    runs,
    setActiveRunId,
    startTask,
    stopRun
  }
}
