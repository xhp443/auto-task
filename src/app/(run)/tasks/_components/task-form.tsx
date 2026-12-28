'use client'

import { cn } from 'cn'

import { FieldGroup } from '@/components/ui/field'

import { Fields } from './fields'

interface TaskFormProps {
  className?: string
  fields: readonly Invoke.TaskField[]
  values: Record<string, Invoke.TaskFieldValue>
  onChange: (key: string, value: Invoke.TaskFieldValue | undefined) => void
}

/**
 * 任务脚本里用 `fields` 定义的表单，填写的内容会随任务一起传给脚本
 */
export function TaskForm({ className, fields, values, onChange }: TaskFormProps) {
  return (
    <FieldGroup
      className={cn(
        '-mx-1 px-1 py-2',
        'grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-x-10 gap-y-2',
        'w-auto shrink scrollbar-thin overflow-x-hidden overflow-y-auto **:data-[slot=field-label]:shrink-0',
        className
      )}
    >
      {fields.map(item => (
        <Fields key={item.key} field={item} value={values[item.key]} onChange={onChange} />
      ))}
    </FieldGroup>
  )
}
