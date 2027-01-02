import type { ReginField, SeparatorField, TextField } from '../../_components/fields/types'

/**
 * 「保存到变量」字段，用于代码模板里 `{assign}` 位于表达式前面的情况：填写时替换成 `变量名 = `，留空时不保存返回值
 */
export function assignField(defaultValue: string, description?: string): TextField {
  return {
    default: defaultValue,
    description,
    key: 'assign',
    label: '保存到变量',
    type: 'text',
    formatCode(value) {
      if (typeof value !== 'string' || value.trim() === '') {
        return ''
      }
      return `${value} = `
    }
  }
}

/**
 * 识别区域字段
 */
export const REGION_FIELD: ReginField = {
  default: [0, 0, 1, 1],
  description: '默认 (0, 0, 1, 1)，即整个目标窗口',
  key: 'region',
  label: '识别区域（比例 0~1）',
  type: 'regin'
}

/**
 * 分割线字段
 */
export function separatorField({ key, label }: { key: number; label: string } = { key: 0, label: '' }): SeparatorField {
  return {
    key: `separator_${key}`,
    label,
    type: 'separator'
  }
}
