'use client'

import type { FieldMapping } from '.'

import { cn } from 'cn'
import { FileBoxIcon, FolderOpenIcon } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { pickFile, pickFolder } from '@/utils/invoke'

export function File({ controllerProps, field }: React.ComponentProps<FieldMapping['file']>) {
  const directory = field.directory === true
  const value = typeof controllerProps.field.value === 'string' ? controllerProps.field.value : ''

  const choose = () => {
    const picked = directory ? pickFolder(field.label) : pickFile(field.label, field.accept)

    return picked
      .then(path => {
        if (!path) return
        controllerProps.field.onChange(path.replaceAll('\\', '/'))
      })
      .catch(error => {
        toast.error(String(error))
      })
  }

  return (
    <Field data-invalid={controllerProps.fieldState.invalid}>
      <FieldLabel htmlFor={controllerProps.field.name}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <Button
        aria-invalid={controllerProps.fieldState.invalid}
        className="w-full justify-start overflow-hidden font-normal"
        id={controllerProps.field.name}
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
      {controllerProps.fieldState.invalid && <FieldError errors={[controllerProps.fieldState.error]} />}
    </Field>
  )
}
