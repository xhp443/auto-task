'use client'

import { BooleanField } from './boolean'
import { NumberField } from './number'
import { SelectField } from './select'
import { TextField } from './text'

interface FieldsProps {
  field: Invoke.TaskField
  value: unknown
  onChange: (key: string, value: Invoke.TaskFieldValue | undefined) => void
}

export function Fields({ field, value, onChange }: FieldsProps) {
  switch (field.type) {
    case 'boolean':
      return <BooleanField field={field} value={value} onChange={onChange} />
    case 'number':
      return <NumberField field={field} value={value} onChange={onChange} />
    case 'select':
      return <SelectField field={field} value={value} onChange={onChange} />
    case 'text':
      return <TextField field={field} value={value} onChange={onChange} />
  }
}
