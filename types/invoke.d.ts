namespace Invoke {
  /** 截图方式 */
  type CaptureMethod = 'dxgi' | 'wgc'

  interface FileMetadata {
    isDirectory: boolean
    mtime: number
    size: number
  }

  /** 按键与鼠标的触发方式 */
  type InputMethod = 'lghub' | 'post_message' | 'send_input'

  interface MacroInputEvent {
    button: null | string
    extended: boolean
    key: null | string
    kind: 'keyDown' | 'keyUp' | 'mouseDown' | 'mouseUp' | 'wheel' | (string & {})
    timeMs: number
    wheel: null | number
    x: null | number
    y: null | number
  }

  interface MacroPlayResult {
    durationMs: number
    video: MacroVideo
  }

  interface MacroRecording {
    durationMs: number
    events: MacroInputEvent[]
    video: MacroVideo
  }

  interface MacroStartInfo {
    intervalMs: number
    maxSeconds: number
    shortcut: string
  }

  interface MacroVideo {
    fps: number
    hdr: boolean
    height: number
    method: string
    originX: number
    originY: number
    /** 视频文件的绝对路径 */
    path: string
    width: number
  }

  interface PickCapture {
    hdr: boolean
    height: number
    /** PNG 的 data URL */
    image: string
    /** 实际使用的截图方式 */
    method: string
    originX: number
    originY: number
    width: number
  }

  interface PickRecording extends PickCapture {
    frameCount: number
    id: string
    /** 相邻两帧的时间间隔（毫秒） */
    intervalMs: number
  }

  interface PickWindow {
    handle: number
    title: string
  }

  interface PreparedScript {
    content: string
    path: string
    title: null | string
  }

  interface PreparedTemplate {
    content: string
    description: string
    id: null | number
    name: string
    path: string
  }

  interface SavedTask {
    /** ISO 时间字符串（UTC） */
    createdAt: string
    description: string
    /** 任务表单的字段定义 */
    fields: TaskField[]
    id: number
    title: string
  }

  interface Settings {
    /** 截图方式 */
    captureMethod: Invoke.CaptureMethod
    /** 按键与鼠标的触发方式 */
    inputMethod: Invoke.InputMethod
    /** 开始 / 停止录屏的全局快捷键，规范化后的文本，如 `Ctrl+Alt+C` */
    pickShortcut: string
  }

  type TaskField =
    | (TaskFieldBase & { default?: boolean; type: 'boolean' })
    | (TaskFieldBase & { default?: number; integer?: boolean; max?: number; min?: number; step?: number; type: 'number'; unit?: string })
    | (TaskFieldBase & { default?: string; options: TaskFieldOption[]; placeholder?: string; type: 'select' })
    | (TaskFieldBase & { default?: string; placeholder?: string; type: 'text' })

  interface TaskFieldBase {
    description?: string
    key: string
    label: string
    required?: boolean
  }

  interface TaskFieldOption {
    label: string
    value: string
  }

  type TaskFieldValue = boolean | number | string

  interface Template {
    /** ISO 时间字符串（UTC） */
    createdAt: string
    description: string
    id: number
    name: string
  }
}
