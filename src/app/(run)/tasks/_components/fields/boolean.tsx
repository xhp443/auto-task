'use client'

import type { TaskFieldProps } from './shared'

import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'

import { fieldId } from './shared'

export function BooleanField({ field, value, onChange }: TaskFieldProps<Extract<Invoke.TaskField, { type: 'boolean' }>>) {
  const checked = typeof value === 'boolean' ? value : (field.default ?? false)

  return (
    <Field orientation="horizontal">
      <FieldLabel htmlFor={fieldId(field.key)}>{field.label}</FieldLabel>
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
      <Switch
        checked={checked}
        id={fieldId(field.key)}
        onCheckedChange={next => {
          onChange(field.key, next)
        }}
      />
    </Field>
  )
}
