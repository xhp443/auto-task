'use client'

import type { FieldMapping } from '.'
import type React from 'react'

import { SquareDashedIcon } from 'lucide-react'

import { PickDialog } from '@/components/pick-dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

import { alignPickedValue } from '../../_utils/number'

const AXES = ['x', 'y', 'width', 'height'] as const

export function Region({ controllerProps, field }: React.ComponentProps<FieldMapping['regin']>) {
  const value: [number, number, number, number] = (controllerProps.field.value as [number, number, number, number] | undefined) ?? [
    field.default?.[0] ?? 0,
    field.default?.[1] ?? 0,
    field.default?.[2] ?? 1,
    field.default?.[3] ?? 1
  ]

  const updateAxis = (index: number, next: number) => {
    const region = [...value]
    region[index] = Number.isNaN(next) ? 0 : next
    controllerProps.field.onChange(region)
  }

  return (
    <FieldGroup>
      <Field data-invalid={controllerProps.fieldState.invalid}>
        <FieldLabel htmlFor={`${controllerProps.field.name}-${AXES[0]}`}>
          {field.label} {field.required && <span className="text-destructive">*</span>}
        </FieldLabel>
        <div className="flex gap-2">
          <div className="grid grow grid-cols-2 gap-2">
            {AXES.map((axis, index) => (
              <Input
                key={axis}
                aria-invalid={controllerProps.fieldState.invalid}
                aria-label={axis}
                autoComplete="off"
                className="font-mono"
                id={`${controllerProps.field.name}-${axis}`}
                max={1}
                min={0}
                placeholder={axis}
                required={field.required}
                step={0.00001}
                type="number"
                value={value[index]}
                onBlur={controllerProps.field.onBlur}
                onChange={event => {
                  updateAxis(index, event.target.valueAsNumber)
                }}
              />
            ))}
          </div>
          <PickDialog
            mode="region"
            trigger={
              <Button aria-label="框选区域" className="self-end" size="icon">
                <SquareDashedIcon />
              </Button>
            }
            onPicked={({ height, imageHeight, imageWidth, originX, originY, width, x, y }) => {
              controllerProps.field.onChange([
                alignPickedValue(x - originX, imageWidth),
                alignPickedValue(y - originY, imageHeight),
                alignPickedValue(width, imageWidth),
                alignPickedValue(height, imageHeight)
              ])
            }}
          />
        </div>
        {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
        {controllerProps.fieldState.invalid && <FieldError errors={Array.of(controllerProps.fieldState.error).flat()} />}
      </Field>
    </FieldGroup>
  )
}
