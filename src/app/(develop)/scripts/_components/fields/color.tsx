'use client'

import type { FieldMapping } from '.'
import type { ScriptFormValues } from '../../_utils/types'

import { PipetteIcon } from 'lucide-react'
import { useFormContext } from 'react-hook-form'

import { PickDialog } from '@/components/pick-dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { clampChannel, hexToRgb, rgbToHex } from '@/utils/color'

const CHANNEL_LABELS = ['R', 'G', 'B'] as const

export function Color({ controllerProps, field }: React.ComponentProps<FieldMapping['color']>) {
  const form = useFormContext<ScriptFormValues>()

  const value: [number, number, number] = (controllerProps.field.value as [number, number, number] | undefined) ?? [
    field.default?.[0] ?? 0,
    field.default?.[1] ?? 0,
    field.default?.[2] ?? 0
  ]

  const updateChannel = (index: 0 | 1 | 2, next: number) => {
    const channels: [number, number, number] = [...value]
    channels[index] = clampChannel(next)
    controllerProps.field.onChange(channels)
  }

  return (
    <Field data-invalid={controllerProps.fieldState.invalid}>
      <FieldLabel htmlFor={`${controllerProps.field.name}-0`}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <div className="flex gap-2" data-param={field.key}>
        <div className="grid grow grid-cols-3 gap-2">
          {CHANNEL_LABELS.map((label, index) => (
            <Input
              key={label}
              aria-invalid={controllerProps.fieldState.invalid}
              aria-label={label}
              autoComplete="off"
              className="font-mono"
              id={`${controllerProps.field.name}-${index}`}
              max={255}
              min={0}
              placeholder={label}
              required={field.required}
              step={1}
              type="number"
              value={Number.isFinite(value[index]) ? value[index] : 0}
              onBlur={controllerProps.field.onBlur}
              onChange={event => {
                updateChannel(index as 0 | 1 | 2, event.target.valueAsNumber)
              }}
            />
          ))}
        </div>
        <input
          aria-label={`${field.label}取色器`}
          className="size-8 shrink-0 cursor-pointer rounded-lg border border-input bg-transparent"
          type="color"
          value={rgbToHex(value)}
          onChange={event => {
            const [red = 0, green = 0, blue = 0] = hexToRgb(event.target.value)
            controllerProps.field.onChange([red, green, blue])
          }}
        />
        {field.pick && (
          <PickDialog
            mode="color"
            trigger={
              <Button aria-label="从画面取色" size="icon">
                <PipetteIcon />
              </Button>
            }
            onPicked={result => {
              if (!result.color) return

              controllerProps.field.onChange(result.color)

              const patch = field.onPick?.({ ...result, color: result.color }, form.getValues())

              if (!patch) return

              for (const [key, next] of Object.entries(patch)) {
                form.setValue(key, next, { shouldDirty: true, shouldValidate: true })
              }
            }}
          />
        )}
      </div>
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
      {controllerProps.fieldState.invalid && <FieldError errors={Array.of(controllerProps.fieldState.error).flat()} />}
    </Field>
  )
}
