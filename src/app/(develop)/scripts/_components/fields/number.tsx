import type { FieldMapping } from '.'

import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group'

export function Number({ controllerProps, field }: React.ComponentProps<FieldMapping['number']>) {
  return (
    <Field data-invalid={controllerProps.fieldState.invalid}>
      <FieldLabel htmlFor={controllerProps.field.name}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <InputGroup>
        <InputGroupInput
          {...controllerProps.field}
          aria-invalid={controllerProps.fieldState.invalid}
          autoComplete="off"
          className="font-mono"
          id={controllerProps.field.name}
          max={field.max}
          min={field.min}
          required={field.required}
          step={field.step}
          type="number"
        />
        {field.unit && (
          <InputGroupAddon align="inline-end">
            <InputGroupText>{field.unit}</InputGroupText>
          </InputGroupAddon>
        )}
      </InputGroup>
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
      {controllerProps.fieldState.invalid && <FieldError errors={[controllerProps.fieldState.error]} />}
    </Field>
  )
}
