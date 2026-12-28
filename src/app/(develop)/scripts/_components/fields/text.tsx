'use client'

import type { FieldProps } from './types'

import { useController } from 'react-hook-form'

import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

export function Text({ field }: FieldProps<'text'>) {
  const control = useController({ name: field.key })

  return (
    <Field data-invalid={control.fieldState.invalid}>
      <FieldLabel htmlFor={control.field.name}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <Input
        {...control.field}
        aria-invalid={control.fieldState.invalid}
        autoComplete="off"
        id={control.field.name}
        placeholder={field.placeholder}
        required={field.required}
      />
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
      {control.fieldState.invalid && <FieldError errors={[control.fieldState.error]} />}
    </Field>
  )
}
