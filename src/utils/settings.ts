import z from 'zod'

import { invoke } from '@tauri-apps/api/core'

import { isTauriRuntime } from './tauri'

/** 交互方式的全部取值，与 Rust 侧的 `InputMethod` 一一对应 */
export const INPUT_METHODS = ['post_message', 'send_input', 'lghub'] as const

/** 截图方式的全部取值，与 Rust 侧的 `CaptureMethod` 一一对应 */
export const CAPTURE_METHODS = ['wgc', 'dxgi'] as const

/** 录屏快捷键的默认值，与 Rust 侧的 `shortcut::DEFAULT` 保持一致 */
export const DEFAULT_PICK_SHORTCUT = 'Ctrl+Alt+C'

export const settingsSchema = z.object({
  captureMethod: z.enum(CAPTURE_METHODS),
  inputMethod: z.enum(INPUT_METHODS),
  pickShortcut: z.string().min(1)
})

export type Settings = z.infer<typeof settingsSchema>

/** 读不到设置时（浏览器预览）用默认值顶替 */
export const DEFAULT_SETTINGS: Settings = {
  captureMethod: 'wgc',
  inputMethod: 'post_message',
  pickShortcut: DEFAULT_PICK_SHORTCUT
}

/**
 * 读取全局设置
 *
 * 数据存在任务库的 `settings` 表里，缺失的项由后端用默认值补齐。
 */
export function fetchSettings(): Promise<Settings> {
  if (!isTauriRuntime()) return Promise.resolve(DEFAULT_SETTINGS)

  return invoke<unknown>('settings_get').then(value => settingsSchema.parse(value))
}

/**
 * 保存全局设置，返回落库后的值
 */
export function saveSettings(settings: Settings): Promise<Settings> {
  if (!isTauriRuntime()) return Promise.resolve(settings)

  return invoke<unknown>('settings_set', { settings }).then(value => settingsSchema.parse(value))
}
