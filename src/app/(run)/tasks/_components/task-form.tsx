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
    <div className={cn('shrink-0 overflow-hidden rounded-md border bg-muted/40', className)}>
      <FieldGroup
        className={cn(
          'h-full divide-y px-4 *:py-4',
          'scroll-fade-y scrollbar-thin overflow-y-auto',
          'grid grid-cols-[repeat(auto-fill,minmax(400px,1fr))] gap-x-16 gap-y-0',
          '**:data-[slot=field-label]:shrink-0'
        )}
      >
        {fields.map(item => (
          <Fields key={item.key} field={item} value={values[item.key]} onChange={onChange} />
        ))}
      </FieldGroup>
    </div>
  )
}
