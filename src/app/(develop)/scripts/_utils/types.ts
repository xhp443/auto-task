import type { ScriptField } from '../_components/fields/types'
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
  onValuesChange?: (container: HTMLDivElement, values: RecordValue) => void
}
