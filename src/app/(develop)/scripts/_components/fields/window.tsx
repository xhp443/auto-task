'use client'

import type { FieldProps } from './types'

import React from 'react'

import { AppWindowIcon, RefreshCwIcon } from 'lucide-react'
import { useController } from 'react-hook-form'
import { toast } from 'sonner'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { usePickWindows } from '@/hooks/use-pick-windows'
import { isTauriRuntime } from '@/utils/tauri'

export function Window({ field }: FieldProps<'window'>) {
  const [open, setOpen] = React.useState(false)

  const control = useController({ name: field.key })
  const { error, loading, refresh, windows } = usePickWindows(open)

  React.useEffect(() => {
    if (error) {
      toast.error(String(error))
    }
  }, [error])

  const handleOpenChange = (next: boolean) => {
    if (next && !isTauriRuntime()) {
      toast.error('窗口列表只能在桌面端使用')
      return
    }

    setOpen(next)
  }

  return (
    <Field data-invalid={control.fieldState.invalid}>
      <FieldLabel htmlFor={control.field.name}>
        {field.label} {field.required && <span className="text-destructive">*</span>}
      </FieldLabel>
      <InputGroup>
        <InputGroupInput
          {...control.field}
          aria-invalid={control.fieldState.invalid}
          autoComplete="off"
          className="truncate"
          id={control.field.name}
          placeholder={field.placeholder}
          required={field.required}
        />
        <InputGroupAddon align="inline-end">
          <DropdownMenu open={open} onOpenChange={handleOpenChange}>
            <DropdownMenuTrigger
              render={
                <InputGroupButton aria-label="从当前窗口选择标题" size="icon-xs">
                  <AppWindowIcon />
                </InputGroupButton>
              }
            />
            <DropdownMenuContent align="end" className="w-full max-w-lg">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{loading && windows.length === 0 ? '正在读取窗口…' : `当前窗口（${windows.length}）`}</DropdownMenuLabel>
                {windows.map(window => (
                  <DropdownMenuItem
                    key={window.handle}
                    onClick={() => {
                      control.field.onChange(window.title)
                    }}
                  >
                    <span className="truncate" title={window.title}>
                      {window.title}
                    </span>
                  </DropdownMenuItem>
                ))}
                {!loading && windows.length === 0 && <p className="px-1.5 py-1 text-xs text-muted-foreground">没有找到窗口</p>}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem
                  closeOnClick={false}
                  onClick={event => {
                    event.stopPropagation()
                    void refresh()
                  }}
                >
                  <RefreshCwIcon /> 刷新窗口列表
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </InputGroupAddon>
      </InputGroup>
      {field.description && <FieldDescription className="whitespace-pre-wrap">{field.description}</FieldDescription>}
      {control.fieldState.invalid && <FieldError errors={[control.fieldState.error]} />}
    </Field>
  )
}
