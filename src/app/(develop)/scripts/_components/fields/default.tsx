import type { ScriptField } from '../../_utils/types'

import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

export function Default({ param }: { param: ScriptField }) {
  return (
    <Field key={param.key} className="caret-transparent select-none">
      <FieldLabel htmlFor={param.key}>{param.label}</FieldLabel>
      <Input disabled id={param.key} placeholder="未定义组件" />
      {param.description && <FieldDescription className="whitespace-pre-wrap">{param.description}</FieldDescription>}
    </Field>
  )
}
