/* eslint-disable perfectionist/sort-modules */

import type { FieldBase, ScriptField, ScriptFormValues, ScriptFunction } from './types'

import z from 'zod'

import { isUndefined } from 'es-toolkit'

interface ScriptFormSchema {
  /** 每个参数的初始值 */
  defaultValues: ScriptFormValues
  /** 由参数定义生成的校验规则 */
  schema: z.ZodObject<z.ZodRawShape>
}

/**
 * 根据脚本模板的参数定义生成表单 schema 与初始值
 */
export function createScriptSchema(script: ScriptFunction): ScriptFormSchema {
  const shape: Record<string, z.ZodType> = {}
  const defaultValues: ScriptFormValues = {}

  for (const field of script.fields.flat()) {
    shape[field.key] = createFieldSchema(field)
    defaultValues[field.key] = createFieldDefault(field)
  }

  return {
    defaultValues,
    schema: z.object(shape)
  }
}

function createFieldDefault(field: ScriptField): unknown {
  switch (field.type) {
    case 'boolean':
      return field.default ?? false
    case 'color':
      return [...(field.default ?? [0, 0, 0])]
    case 'image':
      return [...(field.default ?? [])]
    case 'number':
      // 空串让输入框保持受控，提交时由 `toNumberOrUndefined` 转回空值
      return field.default ?? ''
    case 'point':
      return [...(field.default ?? [0, 0])]
    case 'regin':
      return [...(field.default ?? [0, 0, 1, 1])]
    case 'select':
      // 没有默认值时保持 undefined，下拉框才会显示 placeholder
      return field.default
    default:
      return field.default ?? ''
  }
}

function createFieldSchema(field: ScriptField): z.ZodType {
  switch (field.type) {
    case 'boolean':
      return z.boolean()

    case 'color':
      return z.tuple([
        createNumberSchema({ int: true, label: `${field.label} R`, max: 255, min: 0 }),
        createNumberSchema({ int: true, label: `${field.label} G`, max: 255, min: 0 }),
        createNumberSchema({ int: true, label: `${field.label} B`, max: 255, min: 0 })
      ])

    case 'file':
      return createStringSchema(field, `请选择${field.label}`)

    case 'image': {
      const message = `请选择${field.label}`
      const item = z.string(message).trim().nonempty(message)
      const schema = z.array(item)

      return field.required ? schema.min(1, message) : schema
    }

    case 'key':
      return createStringSchema(field, `请按下${field.label}`)

    case 'number': {
      const schema = createNumberSchema({ int: field.integer, label: field.label, max: field.max, min: field.min })

      return z.preprocess(toNumberOrUndefined, field.required ? schema : schema.optional())
    }

    case 'point':
      return z.tuple([createRatioSchema(`${field.label} X`), createRatioSchema(`${field.label} Y`)])

    case 'regin':
      return z.tuple([
        createRatioSchema(`${field.label} X`),
        createRatioSchema(`${field.label} Y`),
        createRatioSchema(`${field.label} 宽度`),
        createRatioSchema(`${field.label} 高度`)
      ])

    case 'select': {
      const values = field.options.map(option => option.value)
      const schema = z.string(`请选择${field.label}`).refine(value => values.includes(value), `请选择${field.label}`)

      return field.required ? schema : schema.optional()
    }

    case 'text':
      return createStringSchema(field, `请填写${field.label}`)

    default:
      return z.unknown()
  }
}

function createRatioSchema(label: string) {
  return createNumberSchema({ label, max: 1, min: 0 })
}

function createNumberSchema(rules: { int?: boolean; label: string; max?: number; min?: number }) {
  let schema = z.number(`请填写${rules.label}`)

  if (rules.int) schema = schema.int(`${rules.label}必须是整数`)
  if (!isUndefined(rules.min)) schema = schema.min(rules.min, `${rules.label}不能小于 ${rules.min}`)
  if (!isUndefined(rules.max)) schema = schema.max(rules.max, `${rules.label}不能大于 ${rules.max}`)

  return schema
}

function createStringSchema(param: FieldBase, message: string, pattern?: RegExp) {
  let schema = z.string(message).trim()

  if (pattern) {
    schema = schema.regex(pattern, message)
  }

  return param.required ? schema.nonempty(message) : schema.optional()
}

function toNumberOrUndefined(value: unknown) {
  if (typeof value !== 'string') return value

  const trimmed = value.trim()

  return trimmed === '' ? undefined : Number(trimmed)
}
