'use client'

import type { FieldProps } from './types'

import { ScanTextIcon, XIcon } from 'lucide-react'
import { useController } from 'react-hook-form'

import { PickDialog } from '@/components/pick-dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'

export function Text({ field }: FieldProps<'text'>) {
  const control = useController({ name: field.key })

  return (
    <Field data-invalid={control.fieldState.invalid}>
      <FieldLabel htmlFor={control.field.name}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <div className="flex gap-2">
        <InputGroup>
          <InputGroupInput
            {...control.field}
            aria-invalid={control.fieldState.invalid}
            autoComplete="off"
            id={control.field.name}
            placeholder={field.placeholder}
            required={field.required}
          />
          {field.clearable !== false && control.field.value && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                aria-label="清除输入"
                size="icon-xs"
                onClick={() => {
                  control.field.onChange('')
                }}
              >
                <XIcon />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
        {field.ocr && (
          <PickDialog
            mode="ocr"
            trigger={
              <Button aria-label="从画面识别文字" size="icon">
                <ScanTextIcon />
              </Button>
            }
            onPicked={({ text }) => {
              if (!text) return

              control.field.onChange(text)
            }}
          />
        )}
      </div>
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
      {control.fieldState.invalid && <FieldError errors={[control.fieldState.error]} />}
    </Field>
  )
}
