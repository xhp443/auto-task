'use client'

import type { FieldProps } from './types'

import { cn } from 'cn'
import { FileBoxIcon, FolderOpenIcon } from 'lucide-react'
import { useController } from 'react-hook-form'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { pickFile, pickFolder } from '@/utils/invoke'

export function File({ field }: FieldProps<'file'>) {
  const control = useController({ name: field.key })

  const directory = field.directory === true
  const value = typeof control.field.value === 'string' ? control.field.value : ''

  const choose = () => {
    const picked = directory ? pickFolder(field.label) : pickFile(field.label, field.accept)

    return picked
      .then(path => {
        if (!path) return
        control.field.onChange(path.replaceAll('\\', '/'))
      })
      .catch(error => {
        toast.error(String(error))
      })
  }

  return (
    <Field data-invalid={control.fieldState.invalid}>
      <FieldLabel htmlFor={control.field.name}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <Button
        aria-invalid={control.fieldState.invalid}
        className="w-full justify-start overflow-hidden font-normal"
        id={control.field.name}
        title={value || undefined}
        type="button"
        variant="outline"
        onClick={() => {
          void choose()
        }}
      >
        {directory ? <FolderOpenIcon /> : <FileBoxIcon />}
        <span
          className={cn('min-w-0 truncate', {
            'text-muted-foreground': !value
          })}
        >
          {value || (directory ? '选择目录' : '选择文件')}
        </span>
      </Button>
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
      {control.fieldState.invalid && <FieldError errors={[control.fieldState.error]} />}
    </Field>
  )
}
