'use client'

import type { FieldMapping } from '.'

import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'

export function Boolean({ controllerProps, field }: React.ComponentProps<FieldMapping['boolean']>) {
  return (
    <Field data-invalid={controllerProps.fieldState.invalid} orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={controllerProps.field.name}>
          {field.label} {field.required && <span className="text-destructive">*</span>}
        </FieldLabel>
        {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
        {controllerProps.fieldState.invalid && <FieldError errors={[controllerProps.fieldState.error]} />}
      </FieldContent>
      <Switch
        checked={!!controllerProps.field.value}
        id={controllerProps.field.name}
        name={controllerProps.field.name}
        required={field.required}
        onBlur={controllerProps.field.onBlur}
        onCheckedChange={checked => {
          controllerProps.field.onChange(checked)
        }}
      />
    </Field>
  )
}
