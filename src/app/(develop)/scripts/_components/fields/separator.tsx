import type { FieldProps } from './types'

import { FieldSeparator } from '@/components/ui/field'

export function Separator({ field }: FieldProps<'separator'>) {
  return <FieldSeparator>{field.label}</FieldSeparator>
}
