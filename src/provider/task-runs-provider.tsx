'use client'

import type React from 'react'

import { TaskRunsContext, useTaskRunsState } from '@/hooks/use-task-runs'

/**
 * 把任务运行状态放在根布局里，页面切换后仍然保留运行状态与日志
 */
export function TaskRunsProvider({ children }: React.PropsWithChildren) {
  const value = useTaskRunsState()

  return <TaskRunsContext.Provider value={value}>{children}</TaskRunsContext.Provider>
}
