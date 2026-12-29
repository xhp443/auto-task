'use client'

import type { DrawColor } from '@/hooks/use-draw-runner'

import React from 'react'

import { clamp, pick } from 'es-toolkit'
import { FileBoxIcon, FileImageIcon, PipetteIcon, RefreshCwIcon, SearchIcon, SquareIcon, XIcon } from 'lucide-react'
import { useImmer } from 'use-immer'
import { useShallow } from 'zustand/shallow'

import { PickDialog } from '@/components/pick-dialog'
import { ScriptOutput } from '@/components/script-output'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from '@/components/ui/combobox'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Separator } from '@/components/ui/separator'
import { useDrawRunner } from '@/hooks/use-draw-runner'
import { useLocalStore } from '@/store/local'
import { clampChannel, hexToRgb, rgbToHex } from '@/utils/color'

interface DrawSource {
  handle: null | number
  label: string
}

const CHANNEL_LABELS = ['R', 'G', 'B'] as const
const SCREEN_SOURCE: DrawSource = { handle: null, label: '全屏屏幕' }

export default function Page() {
  const [pattern, setPattern] = React.useState('')
  const [threshold, setThreshold] = React.useState(1)

  const [color, setColor] = useImmer<DrawColor>([255, 0, 0])

  const thresholdId = React.useId()

  const { setWindowHandle, windowHandles } = useLocalStore(useShallow(state => pick(state, ['setWindowHandle', 'windowHandles'])))
  const target = windowHandles.draw

  const { clear, logs, matchColor, matchText, pickOnnx, pickTemplates, refreshWindows, restart, running, stop, windows } = useDrawRunner()

  const updateColor = (index: number, next: number) => {
    setColor(draft => {
      draft[index] = clampChannel(next)
    })
  }

  const updateThreshold = (next: number) => {
    setThreshold(current => (Number.isFinite(next) ? clamp(next, 0, 1) : current))
  }

  const sources = React.useMemo<DrawSource[]>(
    () => [SCREEN_SOURCE, ...windows.map(window => ({ handle: window.handle, label: window.title }))],
    [windows]
  )
  const selectedSource = React.useMemo(() => sources.find(source => source.handle === target), [sources, target])

  return (
    <div className="flex h-full flex-col gap-4">
      <Card className="shrink-0">
        <CardHeader>
          <CardTitle>截图来源</CardTitle>
          <CardDescription>选择窗口时只截取该窗口客户区，不会把绘制框和标签截进去识别</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Combobox<DrawSource>
            itemToStringLabel={source => source.label}
            itemToStringValue={source => String(source.handle ?? 'screen')}
            items={sources}
            value={selectedSource ?? null}
            onValueChange={value => {
              if (!value || value.handle === target) return

              setWindowHandle('draw', value.handle)

              if (running) {
                void restart(value.handle)
              }
            }}
          >
            <ComboboxInput className="w-full max-w-xl *:data-[slot=input-group-control]:truncate" placeholder="选择要截取的画面" />
            <ComboboxContent>
              <ComboboxEmpty>没有匹配的窗口</ComboboxEmpty>
              <ComboboxList>
                {(source: DrawSource) => (
                  <ComboboxItem key={source.handle ?? 'screen'} value={source}>
                    {source.label}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
          <Button
            variant="secondary"
            onClick={() => {
              void refreshWindows()
            }}
          >
            <RefreshCwIcon /> 刷新窗口
          </Button>
        </CardContent>
      </Card>

      <Separator />

      <div className="grid grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>ONNX 识别</CardTitle>
            <CardDescription>选择 ONNX 模型文件，在屏幕上绘制所有匹配项</CardDescription>
            <CardAction>
              <Button
                disabled={running}
                onClick={() => {
                  void pickOnnx(target)
                }}
              >
                <FileBoxIcon /> 选择 ONNX 文件
              </Button>
            </CardAction>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>模板匹配</CardTitle>
            <CardDescription>选择模板图片（可多选），在屏幕上绘制匹配项</CardDescription>
            <CardAction>
              <Button
                disabled={running}
                onClick={() => {
                  void pickTemplates(target)
                }}
              >
                <FileImageIcon /> 选择模板图片
              </Button>
            </CardAction>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>颜色匹配</CardTitle>
            <CardDescription>设置目标颜色与相似度阈值，在屏幕上绘制匹配项</CardDescription>
            <CardAction>
              <Button
                disabled={running}
                onClick={() => {
                  void matchColor(color, threshold, target)
                }}
              >
                <SearchIcon /> 开始匹配
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <div className="flex items-center gap-2">
              <div className="grid grid-cols-3 gap-2">
                {CHANNEL_LABELS.map((label, index) => (
                  <Input
                    key={label}
                    aria-label={label}
                    autoComplete="off"
                    className="w-18 font-mono"
                    max={255}
                    min={0}
                    placeholder={label}
                    step={1}
                    type="number"
                    value={color[index]}
                    onChange={event => {
                      updateColor(index, event.target.valueAsNumber)
                    }}
                  />
                ))}
              </div>
              <input
                aria-label="颜色选择器"
                className="size-8 shrink-0 cursor-pointer rounded-lg border border-input bg-transparent"
                type="color"
                value={rgbToHex(color)}
                onChange={event => {
                  setColor(hexToRgb(event.target.value))
                }}
              />
              <PickDialog
                mode="color"
                source="draw"
                trigger={
                  <Button aria-label="从画面取色" size="icon">
                    <PipetteIcon />
                  </Button>
                }
                onPicked={result => {
                  if (result.color) setColor(result.color)
                }}
              />
            </div>
            <Field className="w-auto gap-1.5" orientation="horizontal">
              <FieldLabel htmlFor={thresholdId}>阈值</FieldLabel>
              <Input
                className="w-20 font-mono"
                id={thresholdId}
                max={1}
                min={0}
                step={0.01}
                type="number"
                value={threshold}
                onChange={event => {
                  updateThreshold(event.target.valueAsNumber)
                }}
              />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>文字匹配</CardTitle>
            <CardDescription>识别屏幕文字，按正则表达式匹配并绘制匹配项</CardDescription>
            <CardAction>
              <Button
                disabled={running || pattern.length === 0}
                onClick={() => {
                  void matchText(pattern, target)
                }}
              >
                <SearchIcon /> 开始匹配
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <InputGroup className="max-w-xs">
              <InputGroupInput
                autoComplete="off"
                placeholder="正则表达式，例如：^确定$|取消"
                value={pattern}
                onChange={event => {
                  setPattern(event.target.value.trim())
                }}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void matchText(pattern, target)
                  }
                }}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  aria-label="清空输入"
                  hidden={pattern.length === 0}
                  size="icon-xs"
                  onClick={() => {
                    setPattern('')
                  }}
                >
                  <XIcon />
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </CardContent>
        </Card>
      </div>

      <Separator />

      <Card className="grow">
        <CardHeader>
          <CardTitle>绘制输出</CardTitle>
          <CardDescription>选择文件后自动开始绘制，重新选择会替换当前绘制结果</CardDescription>
          <CardAction>
            {running && (
              <Button
                variant="destructive"
                onClick={() => {
                  void stop()
                }}
              >
                <SquareIcon /> 停止绘制
              </Button>
            )}
          </CardAction>
        </CardHeader>
        <CardContent className="h-full overflow-hidden">
          {(running || logs.length > 0) && <ScriptOutput className="h-full" logs={logs} running={running} onClear={clear} />}
        </CardContent>
      </Card>
    </div>
  )
}
