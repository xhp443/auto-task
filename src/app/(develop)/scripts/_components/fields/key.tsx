'use client'

import type { FieldMapping } from '.'

import { XIcon } from 'lucide-react'

import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'

/** 浏览器键名到脚本运行时键名的映射 */
const KEY_ALIASES: Record<string, string> = {
  ' ': 'space',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  Backspace: 'backspace',
  Delete: 'delete',
  Enter: 'enter',
  Escape: 'esc',
  PageDown: 'pagedown',
  PageUp: 'pageup',
  Tab: 'tab'
}

/** 单独按下时忽略，等待真正的按键 */
const MODIFIER_KEYS = new Set(['Alt', 'Control', 'Meta', 'Shift'])

export function Key({ controllerProps, field }: React.ComponentProps<FieldMapping['key']>) {
  return (
    <Field data-invalid={controllerProps.fieldState.invalid}>
      <FieldLabel htmlFor={controllerProps.field.name}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <InputGroup>
        <InputGroupInput
          {...controllerProps.field}
          readOnly
          aria-invalid={controllerProps.fieldState.invalid}
          autoComplete="off"
          className="cursor-pointer font-mono caret-transparent select-none"
          id={controllerProps.field.name}
          placeholder={field.combo ? '点击后按下组合键，如 ctrl+a' : '点击后按下按键'}
          value={(controllerProps.field.value as string | undefined) ?? ''}
          onKeyDown={event => {
            event.preventDefault()
            if (MODIFIER_KEYS.has(event.key)) return
            event.stopPropagation()
            controllerProps.field.onChange(toKeyCombo(event, field.combo))
          }}
        />
        {controllerProps.field.value && (
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              aria-label="清除按键"
              size="icon-xs"
              onClick={() => {
                controllerProps.field.onChange('')
              }}
            >
              <XIcon />
            </InputGroupButton>
          </InputGroupAddon>
        )}
      </InputGroup>
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
      {controllerProps.fieldState.invalid && <FieldError errors={[controllerProps.fieldState.error]} />}
    </Field>
  )
}

function toKeyCombo(event: React.KeyboardEvent<HTMLInputElement>, combo?: boolean) {
  const key = KEY_ALIASES[event.key] ?? event.key.toLowerCase()
  if (!combo) return key

  const modifiers = [event.ctrlKey && 'ctrl', event.altKey && 'alt', event.shiftKey && 'shift', event.metaKey && 'meta'].filter(Boolean)

  return [...modifiers, key].join('+')
}
