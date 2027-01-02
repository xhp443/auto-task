import { invoke } from '@tauri-apps/api/core'

import { isTauriRuntime } from './tauri'

/**
 * 取消正在进行的录屏
 */
export async function cancelPick() {
  await invoke('pick_cancel')
}

/**
 * 按设置里的截图方式截取画面，`target` 为空时抓主显示器整屏
 */
export function capturePick(target: null | number) {
  return invoke<Invoke.PickCapture>('pick_capture', { target })
}

let runSequence = 0

/**
 * 生成一次运行的唯一标识
 *
 * 前端先登记运行再把 ID 交给后端，避免脚本输出早于运行状态建立。
 */
export function createRunId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  runSequence += 1

  return `${Date.now().toString(36)}-${runSequence.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * 删除任务
 */
export async function deleteTask(id: number) {
  await invoke('task_delete', { id })
}

/**
 * 删除模板
 */
export async function deleteTemplate(id: number) {
  await invoke('template_delete', { id })
}

/**
 * 列出已保存的任务
 *
 * 非桌面环境没有 SQLite，返回空列表。
 */
export function fetchSavedTasks() {
  if (!isTauriRuntime()) return Promise.resolve([])

  return invoke<Invoke.SavedTask[]>('task_list')
}

/**
 * 列出已保存的模板
 *
 * 非桌面环境没有 SQLite，返回空列表。
 */
export function fetchTemplates() {
  if (!isTauriRuntime()) return Promise.resolve([])

  return invoke<Invoke.Template[]>('template_list')
}

/**
 * 读取文件元信息，文件不存在时返回 `null`
 */
export function fileMetadata(path: string) {
  return invoke<Invoke.FileMetadata | null>('file_metadata', { path })
}

/**
 * 列出可截图的顶层窗口
 */
export function listPickWindows() {
  return invoke<Invoke.PickWindow[]>('pick_windows')
}

/**
 * 新建任务：把编辑器脚本重置为模板内容
 */
export function newScript(): Promise<Invoke.PreparedScript> {
  if (!isTauriRuntime()) {
    return Promise.resolve({ content: '', path: '', title: null })
  }

  return invoke<Invoke.PreparedScript>('script_new')
}

/**
 * 新建模板：用默认模板创建默认文件
 */
export function newTemplate(): Promise<Invoke.PreparedTemplate> {
  if (!isTauriRuntime()) {
    return Promise.resolve({ content: '', description: '', id: null, name: '', path: '' })
  }

  return invoke<Invoke.PreparedTemplate>('template_new')
}

/**
 * 识别 base64 PNG 图片里的文字，按识别顺序返回文本
 */
export function ocrImage(image: string) {
  return invoke<string[]>('ocr_image', { image })
}

/**
 * 把任务载入编辑器文件，返回编辑器要加载的内容与任务标题
 */
export function openTask(id: number) {
  return invoke<Invoke.PreparedScript>('task_open', { id })
}

/**
 * 打开模板，返回编辑器要加载的内容与模板文件路径
 */
export function openTemplate(id: number) {
  return invoke<Invoke.PreparedTemplate>('template_open', { id })
}

/**
 * 选择测试绘制用的模板图片，可多选
 */
export function pickDrawImages() {
  return invoke<string[]>('draw_pick_images')
}

/**
 * 选择测试绘制用的 ONNX 模型
 */
export function pickDrawOnnx() {
  return invoke<null | string>('draw_pick_onnx')
}

/**
 * 选择单个文件，取消时返回 `null`
 */
export function pickFile(title: string, extensions?: readonly string[]) {
  return invoke<null | string>('pick_file', { extensions: extensions ? [...extensions] : null, title })
}

/**
 * 选择多个文件，取消时返回空列表
 */
export function pickFiles(title: string, extensions?: readonly string[]) {
  return invoke<string[]>('pick_files', { extensions: extensions ? [...extensions] : null, title })
}

/**
 * 选择文件夹，取消时返回 `null`
 */
export function pickFolder(title: string) {
  return invoke<null | string>('pick_folder', { title })
}

/**
 * 读取录屏中的某一帧
 */
export function pickRecordFrame(recordingId: string, index: number) {
  return invoke<Invoke.PickCapture>('pick_record_frame', { index, recordingId })
}

/**
 * 脚本根目录：开发时是项目里的 `python/`，安装后是用户数据目录下的 `python/`
 */
export function projectRoot() {
  return invoke<string>('project_root')
}

/**
 * 以文本形式读取文件，文件不存在时返回 `null`
 */
export function readTextFile(path: string) {
  return invoke<null | string>('read_text_file', { path })
}

/**
 * 把脚本重置为模板，返回模板内容
 */
export function resetScript() {
  return invoke<string>('script_reset')
}

/**
 * 用默认模板重置模板文件，返回重置后的内容
 */
export function resetTemplate(path: string) {
  return invoke<string>('template_reset', { path })
}

/**
 * 运行编辑器里的脚本
 */
export async function runScript(code: string, runId: string) {
  await invoke('script_run', { code, runId })
}

/**
 * 运行保存的任务，`values` 是任务表单填写的内容
 */
export async function runTask(id: number, runId: string, values: Record<string, unknown> = {}) {
  await invoke('task_run', { id, runId, values: JSON.stringify(values) })
}

/**
 * 运行编辑器里的模板代码
 */
export async function runTemplate(path: string, code: string, runId: string) {
  await invoke('template_run', { code, path, runId })
}

/**
 * 选择保存文件的路径，取消时返回 `null`
 */
export function saveFile(title: string, defaultName?: string, extensions?: readonly string[]) {
  return invoke<null | string>('save_file', {
    defaultName: defaultName ?? null,
    extensions: extensions ? [...extensions] : null,
    title
  })
}

/**
 * 把编辑器里的脚本保存为任务，标题和描述取自脚本里的 `Task`
 *
 * 传了 `id` 时更新对应任务，否则新增一条。
 */
export function saveTask(code: string, id: null | number) {
  return invoke<Invoke.SavedTask>('task_save', { code, id })
}

/**
 * 保存模板代码并同步到 python/templates，传了 `id` 时更新，否则新增
 */
export function saveTemplate(id: null | number, name: string, description: string, code: string) {
  return invoke<Invoke.Template>('template_save', { code, description, id, name })
}

/**
 * 把消息发给语言服务器
 */
export async function sendLsp(server: string, message: string) {
  await invoke('lsp_send', { message, server })
}

/**
 * 启动测试绘制
 */
export async function startDraw(
  id: string,
  mode: 'color' | 'onnx' | 'template' | 'text',
  paths: string[],
  pattern?: string,
  target?: null | number,
  color?: null | readonly [number, number, number],
  threshold?: null | number
) {
  await invoke('draw_start', { color, id, mode, paths, pattern, target, threshold })
}

/**
 * 启动语言服务器
 */
export async function startLsp(server: string, cwd: string) {
  await invoke('lsp_start', { cwd, server })
}

/**
 * 准备回放键鼠操作并同时录制画面，返回开始 / 停止回放的快捷键名称
 */
export function startMacroPlayback(target: null | number, events: string) {
  return invoke<Invoke.MacroStartInfo>('macro_play_start', { events, target })
}

/**
 * 开始键鼠与画面录制，返回停止快捷键和帧间隔信息
 */
export function startMacroRecording(target: null | number) {
  return invoke<Invoke.MacroStartInfo>('macro_start', { target })
}

/**
 * 准备录屏并等待快捷键开始，返回快捷键名称用于提示
 */
export function startPickRecording(target: null | number) {
  return invoke<string>('pick_record_start', { target })
}

/**
 * 停止测试绘制
 */
export async function stopDraw() {
  await invoke('draw_stop')
}

/**
 * 停止语言服务器
 */
export async function stopLsp(server: string) {
  await invoke('lsp_stop', { server })
}

/**
 * 停止键鼠操作回放，结果通过 `macro://played` 事件返回
 */
export async function stopMacroPlayback() {
  await invoke('macro_play_stop')
}

/**
 * 停止键鼠与画面录制，结果通过 `macro://recorded` 事件返回
 */
export async function stopMacroRecording() {
  await invoke('macro_stop')
}

/**
 * 手动停止当前录屏
 */
export async function stopPickRecording() {
  await invoke('pick_record_stop')
}

/**
 * 停止指定运行
 */
export async function stopScript(runId: string) {
  await invoke('script_stop', { runId })
}

/**
 * 语言服务器的工作区根目录（`pyproject.toml` 所在目录）
 */
export function workspaceRoot() {
  return invoke<string>('workspace_root')
}

/**
 * 写入 base64 编码的二进制文件，父目录不存在时自动创建
 */
export async function writeBase64File(path: string, content: string) {
  await invoke('write_base64_file', { content, path })
}

/**
 * 写入文本文件，父目录不存在时自动创建
 */
export async function writeTextFile(path: string, content: string) {
  await invoke('write_text_file', { content, path })
}
