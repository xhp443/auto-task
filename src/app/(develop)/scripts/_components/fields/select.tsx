'use client'

import type { FieldMapping } from '.'

import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { SelectContent, SelectGroup, SelectItem, Select as SelectPrimitive, SelectTrigger, SelectValue } from '@/components/ui/select'

export function Select({ controllerProps, field }: React.ComponentProps<FieldMapping['select']>) {
  return (
    <Field data-invalid={controllerProps.fieldState.invalid}>
      <FieldLabel htmlFor={controllerProps.field.name}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <SelectPrimitive
        items={field.options}
        name={controllerProps.field.name}
        required={field.required}
        value={(controllerProps.field.value as string | undefined) ?? null}
        onValueChange={value => {
          controllerProps.field.onChange(value)
        }}
      >
        <SelectTrigger
          aria-invalid={controllerProps.fieldState.invalid}
          className="w-full"
          id={controllerProps.field.name}
          onBlur={controllerProps.field.onBlur}
        >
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
      {controllerProps.fieldState.invalid && <FieldError errors={[controllerProps.fieldState.error]} />}
    </Field>
  )
}
