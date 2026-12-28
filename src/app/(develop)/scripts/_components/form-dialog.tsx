'use client'

import type { ScriptField, ScriptFormValues, ScriptFunction } from '../_utils/types'
import type { DialogPopupProps } from '@base-ui/react/dialog'

import React from 'react'

import { zodResolver } from '@hookform/resolvers/zod'
import { noop } from 'es-toolkit'
import { Controller, FormProvider, useForm, useWatch } from 'react-hook-form'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup } from '@/components/ui/field'

import { buildScriptCode } from '../_utils/code'
import { createScriptSchema } from '../_utils/schema'
import { Fields } from './fields'

export interface FormDialogActions {
  open: (item: ScriptFunction) => void
}

interface FormDialogProps {
  actionsRef?: React.RefObject<FormDialogActions | null>
  /** 关闭后把焦点交给谁，缺省回到触发按钮 */
  finalFocus?: DialogPopupProps['finalFocus']
  onSubmit?: (code: string) => void
}

interface ScriptFormProps {
  script: ScriptFunction
  onSubmit: (code: string) => void
}

export function FormDialog({ actionsRef: ref, finalFocus, onSubmit = noop }: FormDialogProps) {
  const [open, setOpen] = React.useState(false)
  const [script, setScript] = React.useState<null | ScriptFunction>(null)

  React.useImperativeHandle(
    ref,
    () => ({
      open: item => {
        setScript(item)
        setOpen(true)
      }
    }),
    []
  )

  if (!script) return null

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={newOpen => {
        if (newOpen) return
        setScript(null)
      }}
    >
      <DialogContent finalFocus={finalFocus}>
        <ScriptForm
          key={script.id}
          script={script}
          onSubmit={code => {
            onSubmit(code)
            setOpen(false)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

function ScriptForm({ script, onSubmit }: ScriptFormProps) {
  const containerRef = React.useRef<React.ComponentRef<'div'>>(null)

  const { defaultValues, schema } = React.useMemo(() => createScriptSchema(script), [script])

  const form = useForm<ScriptFormValues>({
    defaultValues,
    resolver: zodResolver(schema)
  })
  const values = useWatch({ control: form.control })

  const code = buildScriptCode(script, values)

  React.useEffect(() => {
    const container = containerRef.current
    if (!container) return

    script.onValuesChange?.(container, values)
  }, [script, values])

  const handleSubmit = (data: ScriptFormValues) => {
    onSubmit(buildScriptCode(script, data))
  }

  const Comp = ({ field }: { field: ScriptField }) => (
    <Controller control={form.control} name={field.key} render={renderProps => <Fields controllerProps={renderProps} field={field} />} />
  )

  return (
    <FormProvider {...form}>
      <DialogHeader>
        <DialogTitle>{script.name}</DialogTitle>
        <DialogDescription>{script.description}</DialogDescription>
      </DialogHeader>

      <FieldGroup ref={containerRef} className="-mx-1 no-scrollbar max-h-[min(calc(100vh-20rem),550px)] scroll-fade-y overflow-y-auto px-1 py-2">
        {script.fields.map((fields, index) => {
          if (Array.isArray(fields)) {
            return (
              <div key={index} className="flex gap-2">
                {fields.map(field => (
                  <Comp key={field.key} field={field} />
                ))}
              </div>
            )
          } else {
            return <Comp key={fields.key} field={fields} />
          }
        })}
      </FieldGroup>

      <p className="-mx-4 -mb-4 block border-t bg-muted px-4 py-2 font-mono break-all">{code}</p>

      <DialogFooter>
        <Field>
          <Button
            onClick={() => {
              void form.handleSubmit(handleSubmit)()
            }}
          >
            插入模板
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              form.reset()
            }}
          >
            重置
          </Button>
        </Field>
      </DialogFooter>
    </FormProvider>
  )
}
