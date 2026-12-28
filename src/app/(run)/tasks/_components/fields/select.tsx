'use client'

import type { TaskFieldProps } from './shared'

import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

import { fieldId } from './shared'

export function SelectField({ field, value, onChange }: TaskFieldProps<Extract<Invoke.TaskField, { type: 'select' }>>) {
  const selected = typeof value === 'string' ? value : (field.default ?? '')

  return (
    <Field orientation="horizontal">
      <FieldLabel htmlFor={fieldId(field.key)}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <Select
        items={field.options}
        value={selected === '' ? null : selected}
        onValueChange={next => {
          if (!next) return
          onChange(field.key, next)
        }}
      >
        <SelectTrigger className="w-full" id={fieldId(field.key)}>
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
      </Select>
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
    </Field>
  )
}
