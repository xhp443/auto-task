export interface TaskFieldProps<T extends Invoke.TaskField> {
  field: T
  value: unknown
  onChange: (key: string, value: Invoke.TaskFieldValue | undefined) => void
}

export function fieldId(key: string) {
  return `task-field-${key}`
}
