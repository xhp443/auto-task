'use client'

import type { TaskFieldProps } from './shared'

import { XIcon } from 'lucide-react'

import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'

import { fieldId } from './shared'

export function TextField({ field, value, onChange }: TaskFieldProps<Extract<Invoke.TaskField, { type: 'text' }>>) {
  const text = typeof value === 'string' ? value : (field.default ?? '')

  return (
    <Field orientation="horizontal">
      <FieldLabel htmlFor={fieldId(field.key)}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <InputGroup>
        <InputGroupInput
          autoComplete="off"
          id={fieldId(field.key)}
          placeholder={field.placeholder}
          required={field.required}
          value={text}
          onChange={event => {
            onChange(field.key, event.target.value)
          }}
        />
        {text !== '' && (
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              aria-label="清除输入"
              size="icon-xs"
              onClick={() => {
                onChange(field.key, '')
              }}
            >
              <XIcon />
            </InputGroupButton>
          </InputGroupAddon>
        )}
      </InputGroup>
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
    </Field>
  )
}
