'use client'

import React from 'react'

import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

/** 修饰键的固定顺序，与 Rust 侧 `shortcut::Modifier::order` 保持一致 */
const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Win'] as const

type Modifier = (typeof MODIFIERS)[number]

/** 浏览器键名 → Rust 侧 `shortcut::key_code` 认识的写法 */
const NAMED_KEYS: Record<string, string> = {
  ' ': 'Space',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  Backspace: 'Backspace',
  Delete: 'Delete',
  End: 'End',
  Enter: 'Enter',
  Escape: 'Esc',
  Home: 'Home',
  Insert: 'Insert',
  PageDown: 'PageDown',
  PageUp: 'PageUp',
  Tab: 'Tab'
}

const MODIFIER_KEYS = new Set(['Alt', 'Control', 'Meta', 'Shift'])

/** 可以单独当快捷键用的键：不参与正常输入，拦截了也不影响打字 */
const STANDALONE_KEYS = new Set(['Delete', 'Down', 'End', 'Home', 'Insert', 'Left', 'PageDown', 'PageUp', 'Right', 'Up'])

/** 小键盘按键的 `event.code`；小键盘和主键盘是两套虚拟键码，不能混用 */
const NUMPAD_KEYS = new Set([
  'Numpad0',
  'Numpad1',
  'Numpad2',
  'Numpad3',
  'Numpad4',
  'Numpad5',
  'Numpad6',
  'Numpad7',
  'Numpad8',
  'Numpad9',
  'NumpadAdd',
  'NumpadDecimal',
  'NumpadDivide',
  'NumpadMultiply',
  'NumpadSubtract'
])

interface ShortcutInputProps {
  disabled?: boolean
  value: string
  onChange: (value: string) => void
}

/**
 * 录屏开始 / 停止快捷键录制框
 *
 * 聚焦后按下组合键即可录入。只按修饰键时先显示预览，等主键按下才提交。
 */
export function ShortcutInput({ disabled, value, onChange }: ShortcutInputProps) {
  const id = React.useId()

  const [focused, setFocused] = React.useState(false)
  const [preview, setPreview] = React.useState<null | string>(null)

  const stop = () => {
    setFocused(false)
    setPreview(null)
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const modifiers = modifiersOf(event)
    const key = mainKeyOf(event)

    // 单独的 Tab / Shift+Tab 是焦点导航，别拦成快捷键
    if (key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey) return

    event.preventDefault()
    event.stopPropagation()

    // 没有修饰键的 Esc 用来放弃本次录制
    if (key === 'Esc' && modifiers.length === 0) {
      event.currentTarget.blur()
      stop()

      return
    }

    if (!key) {
      setPreview(modifiers.length > 0 ? `${modifiers.join('+')}+…` : null)

      return
    }

    if (modifiers.length === 0 && !standaloneAllowed(key)) {
      setPreview('单独按下会拦截正常输入，请加修饰键')

      return
    }

    setPreview(null)
    setFocused(false)
    onChange([...modifiers, key].join('+'))
  }

  return (
    <Field>
      <FieldLabel htmlFor={id}>录屏快捷键</FieldLabel>
      <Input
        readOnly
        className="w-80! cursor-pointer scroll-mb-8 text-center font-mono caret-transparent select-none"
        disabled={disabled}
        id={id}
        value={focused ? (preview ?? '按下快捷键…') : value}
        onBlur={stop}
        onFocus={() => {
          setFocused(true)
        }}
        onKeyDown={handleKeyDown}
      />
      <FieldDescription>点击开始录屏后，在任意界面按下这个组合键开始录屏，再次按下停止并保存；F1–F24、小键盘和方向键可以单独使用</FieldDescription>
    </Field>
  )
}

/**
 * 主键名；只按了修饰键或认不出的键返回 null
 */
function mainKeyOf(event: React.KeyboardEvent) {
  const { code, key } = event

  if (MODIFIER_KEYS.has(key)) return null

  // 小键盘优先看 `code`，否则 NumLock 打开时会和主键盘的数字撞成同一个键
  if (code === 'NumpadEnter') return 'Enter'
  if (NUMPAD_KEYS.has(code)) return code

  if (/^[a-z]$/i.test(key)) return key.toUpperCase()
  if (/^[0-9]$/.test(key) || /^F([1-9]|1[0-9]|2[0-4])$/.test(key)) return key

  return NAMED_KEYS[key] ?? null
}

function modifiersOf(event: React.KeyboardEvent): Modifier[] {
  return MODIFIERS.filter(modifier => {
    if (modifier === 'Ctrl') return event.ctrlKey
    if (modifier === 'Alt') return event.altKey
    if (modifier === 'Shift') return event.shiftKey

    return event.metaKey
  })
}

/** 与 Rust 侧 `standalone_allowed` 保持一致：这些键单独按下不会影响别处打字 */
function standaloneAllowed(key: string) {
  return /^F([1-9]|1[0-9]|2[0-4])$/.test(key) || key.startsWith('Numpad') || STANDALONE_KEYS.has(key)
}
