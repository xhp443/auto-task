'use client'

import type { TaskFieldProps } from './shared'

import React from 'react'

import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group'

import { fieldId } from './shared'

export function NumberField({ field, value, onChange }: TaskFieldProps<Extract<Invoke.TaskField, { type: 'number' }>>) {
  // 输入过程中的原始文本，数值和外部一致时用它，允许 "1." 这类中间状态
  const [draft, setDraft] = React.useState<null | { text: string; value: number | undefined }>(null)

  const external = typeof value === 'number' ? value : undefined
  const text = draft && draft.value === external ? draft.text : external === undefined ? '' : String(external)

  return (
    <Field orientation="horizontal">
      <FieldLabel htmlFor={fieldId(field.key)}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <InputGroup>
        <InputGroupInput
          autoComplete="off"
          className="font-mono"
          id={fieldId(field.key)}
          max={field.max}
          min={field.min}
          required={field.required}
          step={field.step ?? (field.integer ? 1 : 'any')}
          type="number"
          value={text}
          onChange={event => {
            const raw = event.target.value
            const parsed = raw.trim() === '' ? undefined : Number(raw)
            const next = parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined

            setDraft({ text: raw, value: next })
            onChange(field.key, next)
          }}
        />
        {field.unit && (
          <InputGroupAddon align="inline-end">
            <InputGroupText>{field.unit}</InputGroupText>
          </InputGroupAddon>
        )}
      </InputGroup>
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
    </Field>
  )
}
