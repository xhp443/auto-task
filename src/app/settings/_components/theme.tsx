'use client'

import { MonitorCogIcon, MoonStarIcon, SunIcon } from 'lucide-react'
import { useTheme } from 'next-themes'

import { Field, FieldDescription, FieldTitle } from '@/components/ui/field'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

export function Theme() {
  const { setTheme, theme = 'system' } = useTheme()

  return (
    <Field>
      <FieldTitle>主题</FieldTitle>
      <ToggleGroup
        size="lg"
        spacing={2}
        value={[theme]}
        variant="outline"
        onValueChange={value => {
          setTheme(value[0])
        }}
      >
        <ToggleGroupItem value="system">
          <MonitorCogIcon /> 跟随系统
        </ToggleGroupItem>
        <ToggleGroupItem value="light">
          <SunIcon /> 浅色
        </ToggleGroupItem>
        <ToggleGroupItem value="dark">
          <MoonStarIcon /> 深色
        </ToggleGroupItem>
      </ToggleGroup>
      <FieldDescription>改变程序主题色</FieldDescription>
    </Field>
  )
}
