import type { ScreenshotRegion } from '@/app/(tool)/screenshot/_utils/regions'
import type { StateCreator } from 'zustand'

import { produce } from 'immer'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/** 用截图 / 取图弹窗选择窗口的场景 */
export type PickScene = Exclude<WindowScene, 'recorder'>

/** 记住窗口选择的场景 */
export type WindowScene = 'draw' | 'pick' | 'recorder' | 'screenshot'

interface LocalStore {
  /** 上次访问的路由 */
  lastRoute: string
  /** 截图页的区域配置 */
  screenshotRegions: ScreenshotRegion[]
  /** 任务页选中的任务 ID */
  selectedTaskId: null | number
  /** 模板页选中的模板 ID */
  selectedTemplateId: null | number
  /** 各任务表单填写的内容，按任务 ID 存 */
  taskValues: Record<string, Record<string, Invoke.TaskFieldValue>>
  /** 各场景上次选择的窗口句柄，null 表示全屏 */
  windowHandles: Record<WindowScene, null | number>
  /** 键鼠录制页的录制结果与操作列表 */
  recorder: {
    events: Invoke.MacroInputEvent[]
    result: Invoke.MacroRecording | null
  }
  setLastRoute: (route: string) => void
  setRecorderEvents: (next: StateUpdater<Invoke.MacroInputEvent[]>) => void
  setRecorderResult: (next: StateUpdater<Invoke.MacroRecording | null>) => void
  setScreenshotRegions: (next: StateUpdater<ScreenshotRegion[]>) => void
  setSelectedTaskId: (id: null | number) => void
  setSelectedTemplateId: (id: null | number) => void
  setTaskValue: (taskId: number, key: string, value: Invoke.TaskFieldValue | undefined) => void
  setWindowHandle: (scene: WindowScene, handle: null | number) => void
}

type StateUpdater<T> = ((current: T) => T) | T

function middleware(fn: StateCreator<LocalStore>) {
  return persist(fn, {
    name: 'local',
    version: 1
  })
}

/**
 * 存储到 `localStorage` 的数据
 */
export const useLocalStore = create<LocalStore>()(
  middleware(set => ({
    lastRoute: '/tasks',
    screenshotRegions: [],
    selectedTaskId: null,
    selectedTemplateId: null,
    taskValues: {},
    recorder: {
      events: [],
      result: null
    },
    windowHandles: {
      draw: null,
      pick: null,
      recorder: null,
      screenshot: null
    },

    setLastRoute: route => {
      set({ lastRoute: route })
    },
    setRecorderEvents: next => {
      set(state =>
        produce(state, draft => {
          draft.recorder.events = typeof next === 'function' ? next(draft.recorder.events) : next
        })
      )
    },
    setRecorderResult: next => {
      set(state =>
        produce(state, draft => {
          draft.recorder.result = typeof next === 'function' ? next(draft.recorder.result) : next
        })
      )
    },
    setScreenshotRegions: next => {
      set(state => ({
        screenshotRegions: typeof next === 'function' ? next(state.screenshotRegions) : next
      }))
    },
    setSelectedTaskId: id => {
      set({ selectedTaskId: id })
    },
    setSelectedTemplateId: id => {
      set({ selectedTemplateId: id })
    },
    setTaskValue: (taskId, key, value) => {
      set(state =>
        produce(state, draft => {
          const values = (draft.taskValues[String(taskId)] ??= {})

          if (value === undefined) {
            delete values[key]
          } else {
            values[key] = value
          }
        })
      )
    },
    setWindowHandle: (scene, handle) => {
      set(state =>
        produce(state, draft => {
          draft.windowHandles[scene] = handle
        })
      )
    }
  }))
)
