import type { FieldMapping } from '.'

import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

export function Text({ controllerProps, field }: React.ComponentProps<FieldMapping['text']>) {
  return (
    <Field data-invalid={controllerProps.fieldState.invalid}>
      <FieldLabel htmlFor={controllerProps.field.name}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <Input
        {...controllerProps.field}
        aria-invalid={controllerProps.fieldState.invalid}
        autoComplete="off"
        id={controllerProps.field.name}
        placeholder={field.placeholder}
        required={field.required}
      />
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
      {controllerProps.fieldState.invalid && <FieldError errors={[controllerProps.fieldState.error]} />}
    </Field>
  )
}
