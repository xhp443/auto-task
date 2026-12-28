import type { ScriptField } from '../_components/fields/types'
import type { ScriptFunction } from './types'

/**
 * 用表单值替换 `buildCode` 里的 `{占位符}`
 *
 * 没填写的参数保留原占位符，预览里能直接看出还缺什么。
 */
export function buildScriptCode(script: ScriptFunction, values: RecordValue) {
  const replacements = new Map<string, string>()

  const applyField = (field: ScriptField) => {
    switch (field.type) {
      case 'image': {
        const value = values[field.key]

        if (Array.isArray(value)) {
          const paths = value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')

          if (paths.length > 0) {
            replacements.set(field.key, `[${paths.map(path => JSON.stringify(path.trim())).join(', ')}${paths.length > 1 ? ',' : ''}]`)
          }
        }

        return
      }
      case 'point':
      case 'regin': {
        const point = values[field.key]

        if (!Array.isArray(point)) return
        if (!point.every(Number.isFinite)) return

        const axes = field.type === 'point' ? ['x', 'y'] : ['x', 'y', 'width', 'height']

        for (const [index, axis] of axes.entries()) {
          replacements.set(`${field.key}_${axis}`, String(point[index]))
        }
        break
      }
    }

    if (field.codeTemplate) {
      replacements.set(field.key, field.codeTemplate(values[field.key], values))
    } else {
      const text = formatValue(values[field.key])
      if (text !== undefined) {
        replacements.set(field.key, text)
      }
    }
  }

  for (const field of script.fields.flat()) {
    applyField(field)
  }

  return script.buildCode.replace(/\{(\w+)\}/g, (match, key: string) => replacements.get(key) ?? match)
}

function formatValue(value: unknown): string | undefined {
  if (typeof value === 'boolean') return value ? 'True' : 'False'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : undefined
  if (Array.isArray(value)) return `(${value.map(formatValue).join(', ')})`
  if (typeof value !== 'string') return undefined

  const trimmed = value.trim()

  return trimmed === '' ? undefined : trimmed
}
