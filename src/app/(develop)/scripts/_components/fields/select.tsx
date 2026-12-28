'use client'

import type { FieldProps } from './types'

import { useController } from 'react-hook-form'

import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { SelectContent, SelectGroup, SelectItem, Select as SelectPrimitive, SelectTrigger, SelectValue } from '@/components/ui/select'

export function Select({ field }: FieldProps<'select'>) {
  const control = useController({ name: field.key })

  return (
    <Field data-invalid={control.fieldState.invalid}>
      <FieldLabel htmlFor={control.field.name}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <SelectPrimitive
        items={field.options}
        name={control.field.name}
        required={field.required}
        value={(control.field.value as string | undefined) ?? null}
        onValueChange={value => {
          control.field.onChange(value)
        }}
      >
        <SelectTrigger aria-invalid={control.fieldState.invalid} className="w-full" id={control.field.name} onBlur={control.field.onBlur}>
          <SelectValue placeholder={field.placeholder} />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger>
          <SelectGroup>
            {field.options.map(option => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </SelectPrimitive>
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
      {control.fieldState.invalid && <FieldError errors={[control.fieldState.error]} />}
    </Field>
  )
}
