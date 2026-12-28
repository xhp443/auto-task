'use client'

import type { FieldProps } from './types'

import { useController } from 'react-hook-form'

import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'

export function Boolean({ field }: FieldProps<'boolean'>) {
  const control = useController({ name: field.key })

  return (
    <Field data-invalid={control.fieldState.invalid} orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={control.field.name}>
          {field.label} {field.required && <span className="text-destructive">*</span>}
        </FieldLabel>
        {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
        {control.fieldState.invalid && <FieldError errors={[control.fieldState.error]} />}
      </FieldContent>
      <Switch
        checked={!!control.field.value}
        id={control.field.name}
        name={control.field.name}
        required={field.required}
        onBlur={control.field.onBlur}
        onCheckedChange={checked => {
          control.field.onChange(checked)
        }}
      />
    </Field>
  )
}
