'use client'

import type { ScriptFunction } from '../_utils/types'
import type { ScriptField } from './fields/types'

import React from 'react'

import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, FormProvider, useForm, useWatch } from 'react-hook-form'

import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup } from '@/components/ui/field'

import { buildScriptCode } from '../_utils/code'
import { createScriptSchema } from '../_utils/schema'
import { Fields } from './fields'

interface ScriptFormProps {
  script: ScriptFunction
  onSubmit: (code: string) => void
}

export function ScriptForm({ script, onSubmit }: ScriptFormProps) {
  const containerRef = React.useRef<React.ComponentRef<'div'>>(null)

  const { defaultValues, schema } = React.useMemo(() => createScriptSchema(script), [script])

  const form = useForm({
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

  const handleSubmit = (data: RecordValue) => {
    onSubmit(buildScriptCode(script, data))
  }

  const Comp = ({ field }: { field: ScriptField }) => {
    return <Controller control={form.control} name={field.key} render={() => <Fields field={field} />} />
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{script.name}</DialogTitle>
        <DialogDescription>{script.description}</DialogDescription>
      </DialogHeader>

      <FieldGroup
        ref={containerRef}
        className="-mx-1 no-scrollbar max-h-[min(calc(100vh-20rem),550px)] scroll-fade-y overflow-x-clip overflow-y-auto px-1 py-2"
      >
        <FormProvider {...form}>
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
        </FormProvider>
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
    </>
  )
}
