/* eslint-disable perfectionist/sort-modules */

import type { PickResult } from '@/components/pick-dialog/types'
import type { LucideIcon } from 'lucide-react'

/**
 * 脚本模板功能列表的分组
 */
export interface FunctionCategory {
  functions: readonly ScriptFunction[]
  icon: LucideIcon
  id: string
  name: string
}

/**
 * 表单值，key 与 `ScriptParam.key` 一致
 */
export type ScriptFormValues = Record<string, unknown>

/**
 * 脚本模板功能列表中的一项
 */
export interface ScriptFunction {
  /** 插入编辑器的 Python 代码模板，{参数名} 会被替换为对应参数值 */
  buildCode: string
  description: string
  /** 字段定义，按展示顺序排列 */
  fields: readonly (ScriptField | ScriptField[])[]
  /** 全局唯一，建议使用 "分类.功能" */
  id: string
  /** 搜索关键词，支持中文、英文和 API 名 */
  keywords?: readonly string[]
  name: string
  onValuesChange?: (container: HTMLDivElement, values: ScriptFormValues) => void
}

/*=============================================================================*/

export interface FieldBase {
  description?: string
  key: string
  label: string
  required?: boolean
  codeTemplate?: (value: unknown, values: ScriptFormValues) => string
}

export interface BooleanField extends FieldBase {
  default?: boolean
  type: 'boolean'
}

export interface ColorField extends FieldBase {
  /** RGB 每个通道 0~255 */
  default?: readonly [number, number, number]
  /** 是否显示从画面 / 录屏取色的按钮 */
  pick?: boolean
  type: 'color'
  /** 从画面取色后同步修改其他字段，返回需要更新的字段值 */
  onPick?: (result: Required<PickResult>, values: ScriptFormValues) => Partial<ScriptFormValues> | void
}

export interface FileField extends FieldBase {
  accept?: readonly string[]
  default?: string
  /** 选择目录而不是文件 */
  directory?: boolean
  type: 'file'
}

export interface ImageField extends Omit<FieldBase, 'codeTemplate'> {
  default?: readonly string[]
  /** 路径相对脚本目录，缺省 true */
  relative?: boolean
  /** 图片来源，缺省 file + capture */
  sources?: readonly ('capture' | 'file')[]
  type: 'image'
}

/** 按键录入，组合键用 + 连接，如 ctrl+a */
export interface KeyField extends FieldBase {
  combo?: boolean
  default?: string
  type: 'key'
}

export interface NumberField extends FieldBase {
  default?: number
  integer?: boolean
  max?: number
  min?: number
  step?: number
  type: 'number'
  /** 仅用于输入框后缀展示 */
  unit?: string
}

export interface PointField extends FieldBase {
  /** 坐标比例 (x, y) */
  default?: readonly [number, number]
  type: 'point'
}

export interface ReginField extends FieldBase {
  /** 区域比例 (x, y, width, height) */
  default?: readonly [number, number, number, number]
  type: 'regin'
}

export interface SelectField extends FieldBase {
  default?: string
  placeholder?: string
  type: 'select'
  options: readonly {
    description?: string
    label: string
    value: string
  }[]
}

export interface TextField extends FieldBase {
  default?: string
  placeholder?: string
  type: 'text'
}

export type ScriptField =
  BooleanField | ColorField | FileField | ImageField | KeyField | NumberField | PointField | ReginField | SelectField | TextField
