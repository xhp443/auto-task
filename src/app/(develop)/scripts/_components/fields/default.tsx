import type { ScriptField } from './types'

import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

export function Default({ field }: { field: ScriptField }) {
  return (
    <Field key={field.key} className="caret-transparent select-none">
      <FieldLabel htmlFor={field.key}>{field.label}</FieldLabel>
      <Input disabled id={field.key} placeholder="未定义组件" />
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
    </Field>
  )
}
