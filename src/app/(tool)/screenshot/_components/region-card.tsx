'use client'

import type { RegionPatch, ScreenshotRegion } from '../_utils/regions'

import { DownloadIcon, MenuIcon, Trash2Icon, TrashIcon, UploadIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Field, FieldContent, FieldGroup, FieldLabel, FieldTitle } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

import { RegionNumberInput } from './region-number-input'

interface RegionCardProps {
  capture: Invoke.PickCapture | null
  regions: ScreenshotRegion[]
  saving: boolean
  onClear: () => void
  onExport: () => void
  onImport: () => void
  onRemove: (id: number) => void
  onUpdate: (id: number, patch: RegionPatch) => void
}

/**
 * 截图区域列表
 */
export function RegionCard({ capture, regions, saving, onClear, onExport, onImport, onRemove, onUpdate }: RegionCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>截图区域</CardTitle>
        <CardDescription>在右侧截图上拖拽框选，支持多个区域；保存时只保存勾选的区域，并以区域名称作为文件名</CardDescription>
        <CardAction>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button size="icon" variant="outline">
                  <MenuIcon />
                </Button>
              }
            />
            <DropdownMenuContent>
              <DropdownMenuGroup>
                <DropdownMenuItem disabled={saving} onClick={onImport}>
                  <UploadIcon /> 导入
                </DropdownMenuItem>
                <DropdownMenuItem disabled={saving || regions.length === 0} onClick={onExport}>
                  <DownloadIcon /> 导出
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem disabled={regions.length === 0} variant="destructive" onClick={onClear}>
                  <TrashIcon /> 清空
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </CardAction>
      </CardHeader>
      <CardContent className="-my-1 no-scrollbar scroll-fade-b overflow-y-auto py-1">
        {regions.length === 0 ? (
          <p className="px-2 py-1 text-center text-sm text-muted-foreground">
            {capture ? '在右侧画面上按住左键拖拽，即可添加截图区域' : '还没有截图，请先选择要截取的画面'}
          </p>
        ) : (
          <FieldGroup className="gap-2">
            {regions.map(region => (
              <FieldLabel key={region.id}>
                <Field orientation="horizontal">
                  <Checkbox
                    checked={region.selected !== false}
                    className="mt-2! mr-1"
                    disabled={saving}
                    onCheckedChange={checked => {
                      onUpdate(region.id, { selected: checked })
                    }}
                  />
                  <FieldContent className="gap-2">
                    <FieldTitle className="w-full gap-2">
                      <Input
                        autoComplete="off"
                        disabled={!capture}
                        placeholder="区域名称（保存文件名）"
                        value={region.name}
                        onChange={event => {
                          onUpdate(region.id, { name: event.target.value })
                        }}
                      />
                      <Button
                        aria-label={`删除区域 ${region.name}`}
                        disabled={saving}
                        size="icon"
                        variant="secondary"
                        onClick={event => {
                          event.stopPropagation()
                          onRemove(region.id)
                        }}
                      >
                        <Trash2Icon />
                      </Button>
                    </FieldTitle>
                    <RegionNumberInput
                      disabled={!capture}
                      value={region}
                      onChange={value => {
                        onUpdate(region.id, value)
                      }}
                    />
                  </FieldContent>
                </Field>
              </FieldLabel>
            ))}
          </FieldGroup>
        )}
      </CardContent>
    </Card>
  )
}
