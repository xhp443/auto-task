'use client'

import type { FieldMapping } from '.'
import type React from 'react'

import { CrosshairIcon } from 'lucide-react'

import { PickDialog } from '@/components/pick-dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

import { alignPickedValue } from '../../_utils/number'

const AXES = ['x', 'y'] as const

export function Point({ controllerProps, field }: React.ComponentProps<FieldMapping['point']>) {
  const value: [number, number] = (controllerProps.field.value as [number, number] | undefined) ?? [field.default?.[0] ?? 0, field.default?.[1] ?? 0]

  const updateAxis = (index: number, next: number) => {
    const point = [...value]
    point[index] = Number.isNaN(next) ? 0 : next
    controllerProps.field.onChange(point)
  }

  return (
    <FieldGroup>
      <Field data-invalid={controllerProps.fieldState.invalid}>
        <FieldLabel htmlFor={`${controllerProps.field.name}-${AXES[0]}`}>
          {field.label} {field.required && <span className="text-destructive">*</span>}
        </FieldLabel>
        <div className="flex gap-2">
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
          <PickDialog
            mode="point"
            trigger={
              <Button aria-label="获取坐标" size="icon">
                <CrosshairIcon />
              </Button>
            }
            onPicked={({ imageHeight, imageWidth, originX, originY, x: screenX, y: screenY }) => {
              controllerProps.field.onChange([alignPickedValue(screenX - originX, imageWidth), alignPickedValue(screenY - originY, imageHeight)])
            }}
          />
        </div>
        {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
        {controllerProps.fieldState.invalid && <FieldError errors={Array.of(controllerProps.fieldState.error).flat()} />}
      </Field>
    </FieldGroup>
  )
}
