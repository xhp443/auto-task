/* eslint-disable perfectionist/sort-modules */
import type { PickResult } from '@/components/pick-dialog/types'

export interface FieldBase<T extends string> {
  description?: string
  key: string
  label: string
  required?: boolean
  type: T
  formatCode?: (value: unknown, values: RecordValue) => string
}

export interface BooleanField extends FieldBase<'boolean'> {
  default?: boolean
}

export interface ColorField extends FieldBase<'color'> {
  /** RGB 每个通道 0~255 */
  default?: readonly [number, number, number]
  /** 是否显示从画面 / 录屏取色的按钮 */
  pick?: boolean
  /** 从画面取色后同步修改其他字段，返回需要更新的字段值 */
  onPick?: (
    result: PickResult & {
      color: [number, number, number]
    },
    values: RecordValue
  ) => Partial<RecordValue> | void
}

export interface FileField extends FieldBase<'file'> {
  accept?: readonly string[]
  default?: string
  /** 选择目录而不是文件 */
  directory?: boolean
}

export interface ImageField extends Omit<FieldBase<'image'>, 'formatCode'> {
  default?: readonly string[]
  /** 路径相对脚本目录，缺省 true */
  relative?: boolean
  /** 图片来源，缺省 file + capture */
  sources?: readonly ('capture' | 'file')[]
}

/** 按键录入，组合键用 + 连接，如 ctrl+a */
export interface KeyField extends FieldBase<'key'> {
  combo?: boolean
  default?: string
}

export interface NumberField extends FieldBase<'number'> {
  default?: number
  integer?: boolean
  max?: number
  min?: number
  step?: number
  /** 仅用于输入框后缀展示 */
  unit?: string
}

export interface PointField extends FieldBase<'point'> {
  /** 坐标比例 (x, y) */
  default?: readonly [number, number]
}

export interface ReginField extends FieldBase<'regin'> {
  /** 区域比例 (x, y, width, height) */
  default?: readonly [number, number, number, number]
}

export interface SelectField extends FieldBase<'select'> {
  default?: string
  placeholder?: string
  options: readonly {
    description?: string
    label: string
    value: string
  }[]
}

export interface TextField extends FieldBase<'text'> {
  /** 是否显示清除输入的按钮，缺省显示 */
  clearable?: boolean
  default?: string
  /** 是否显示从画面识别文字填入的按钮，缺省不显示 */
  ocr?: boolean
  placeholder?: string
}

export interface WindowField extends FieldBase<'window'> {
  default?: string
  placeholder?: string
}

export interface SeparatorField extends Omit<FieldBase<'separator'>, 'label'> {
  default?: never
  key: `separator_${string}`
  label?: string
}

export type ScriptField =
  | BooleanField
  | ColorField
  | FileField
  | ImageField
  | KeyField
  | NumberField
  | PointField
  | ReginField
  | SelectField
  | SeparatorField
  | TextField
  | WindowField

export interface FieldProps<T extends ScriptField['type']> {
  field: Extract<ScriptField, { type: T }>
}
