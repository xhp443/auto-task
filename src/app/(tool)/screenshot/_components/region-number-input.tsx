import type { RegionBox, ScreenshotRegion } from '../_utils/regions'

import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

interface RegionNumberInputProps {
  disabled: boolean
  value: ScreenshotRegion
  onChange: (value: Partial<RegionBox>) => void
}

const FIELDS: { key: keyof RegionBox; label: string }[] = [
  { key: 'x', label: 'X' },
  { key: 'y', label: 'Y' },
  { key: 'width', label: '宽' },
  { key: 'height', label: '高' }
]

/**
 * 区域坐标和尺寸输入
 */
export function RegionNumberInput({ disabled, value, onChange }: RegionNumberInputProps) {
  return (
    <FieldGroup className="grid grid-cols-2 gap-2">
      {FIELDS.map(field => {
        const fieldId = `region-${value.id}-${field.key}`

        return (
          <Field key={field.key} orientation="horizontal">
            <FieldLabel className="w-4 justify-center" htmlFor={fieldId}>
              {field.label}
            </FieldLabel>
            <Input
              disabled={disabled}
              id={fieldId}
              min={0}
              step={1}
              type="number"
              value={value[field.key]}
              onChange={event => {
                onChange({
                  [field.key]: Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : 0
                })
              }}
            />
          </Field>
        )
      })}
    </FieldGroup>
  )
}
