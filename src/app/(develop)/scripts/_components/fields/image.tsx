'use client'

import type { FieldMapping } from '.'

import { FileImageIcon, FolderOpenIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { pickFiles, pickFolder } from '@/utils/invoke'

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'bmp', 'webp']

export function Image({ controllerProps, field }: React.ComponentProps<FieldMapping['image']>) {
  const paths = Array.isArray(controllerProps.field.value)
    ? controllerProps.field.value.filter((item): item is string => typeof item === 'string')
    : []

  const addPaths = (selected: readonly string[]) => {
    const next = Array.from(new Set([...paths, ...selected.map(normalizePath)]))

    if (next.length !== paths.length) {
      controllerProps.field.onChange(next)
    }
  }

  return (
    <Field data-invalid={controllerProps.fieldState.invalid}>
      <FieldLabel htmlFor={controllerProps.field.name}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <div className="flex flex-col gap-2">
        <div className="flex gap-2" id={controllerProps.field.name}>
          <Button
            size="sm"
            type="button"
            variant="outline"
            onClick={() => {
              void pickFiles(field.label, IMAGE_EXTENSIONS)
                .then(selected => {
                  addPaths(selected)
                })
                .catch(error => {
                  toast.error(String(error))
                })
            }}
          >
            <FileImageIcon /> 选择图片
          </Button>
          <Button
            size="sm"
            type="button"
            variant="outline"
            onClick={() => {
              void pickFolder(field.label)
                .then(path => {
                  if (path) addPaths([path])
                })
                .catch(error => {
                  toast.error(String(error))
                })
            }}
          >
            <FolderOpenIcon /> 选择文件夹
          </Button>
        </div>
        {paths.length > 0 && (
          <div className="flex flex-col gap-1">
            {paths.map(path => (
              <div key={path} className="flex items-center gap-1 rounded-md border bg-muted/30 px-2 py-1 font-mono text-xs">
                <span className="flex-1 truncate" title={path}>
                  {path}
                </span>
                <Button
                  aria-label="移除"
                  size="icon-xs"
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    controllerProps.field.onChange(paths.filter(item => item !== path))
                  }}
                >
                  <XIcon />
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
      {controllerProps.fieldState.invalid && <FieldError errors={[controllerProps.fieldState.error]} />}
    </Field>
  )
}

function normalizePath(path: string) {
  return path.replaceAll('\\', '/')
}
