'use client'

import type React from 'react'

import { cn } from 'cn'
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TableCell, TableRow } from '@/components/ui/table'

const KIND_OPTIONS = [
  { label: '按键按下', value: 'keyDown' },
  { label: '按键松开', value: 'keyUp' },
  { label: '鼠标按下', value: 'mouseDown' },
  { label: '鼠标松开', value: 'mouseUp' },
  { label: '滚轮', value: 'wheel' }
] as const

const BUTTON_OPTIONS = [
  { label: '左键', value: 'left' },
  { label: '右键', value: 'right' },
  { label: '中键', value: 'middle' },
  { label: '侧键 1', value: 'x1' },
  { label: '侧键 2', value: 'x2' }
] as const

export type EventPatch = Partial<MacroInputEvent>

export type MacroInputEvent = Invoke.MacroInputEvent

interface EventRowProps {
  active: boolean
  canMoveDown: boolean
  canMoveUp: boolean
  event: MacroInputEvent
  index: number
  rowRef?: React.Ref<HTMLTableRowElement>
  onChange: (patch: EventPatch) => void
  onInsert: () => void
  onMove: (offset: -1 | 1) => void
  onRemove: () => void
  onSelect: () => void
}

export function EventRow({ active, canMoveDown, canMoveUp, event, index, rowRef, onChange, onInsert, onMove, onRemove, onSelect }: EventRowProps) {
  const isKey = event.kind === 'keyDown' || event.kind === 'keyUp'
  const isButton = event.kind === 'mouseDown' || event.kind === 'mouseUp'
  const hasPosition = event.kind !== 'keyDown' && event.kind !== 'keyUp'

  const stop = (event: React.SyntheticEvent) => {
    event.stopPropagation()
  }

  return (
    <TableRow
      ref={rowRef}
      className={cn('cursor-pointer scroll-mt-10', {
        'bg-primary/10 hover:bg-primary/15': active
      })}
      data-state={active ? 'selected' : undefined}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect()
        }
      }}
    >
      <TableCell>
        <Input
          aria-label={`第 ${index + 1} 个操作时间`}
          className="h-7 w-20 font-mono"
          min={0}
          step={10}
          type="number"
          value={event.timeMs}
          onChange={event => {
            onChange({
              timeMs: Number.isFinite(event.target.valueAsNumber) ? Math.max(0, Math.round(event.target.valueAsNumber)) : 0
            })
          }}
          onClick={stop}
        />
      </TableCell>
      <TableCell>
        <div onClick={stop}>
          <Select
            items={KIND_OPTIONS}
            value={event.kind}
            onValueChange={value => {
              if (!value) return
              onChange({ kind: value })
            }}
          >
            <SelectTrigger aria-label={`第 ${index + 1} 个操作类型`} className="h-7 w-28" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger>
              <SelectGroup>
                {KIND_OPTIONS.map(option => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      </TableCell>
      <TableCell>
        {isButton ? (
          <div onClick={stop}>
            <Select
              items={BUTTON_OPTIONS}
              value={event.button ?? 'left'}
              onValueChange={value => {
                if (!value) return
                onChange({ button: value })
              }}
            >
              <SelectTrigger aria-label={`第 ${index + 1} 个操作按钮`} className="h-7 w-28" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent alignItemWithTrigger>
                <SelectGroup>
                  {BUTTON_OPTIONS.map(option => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        ) : (
          <Input
            aria-label={`第 ${index + 1} 个操作按键`}
            autoComplete="off"
            className="h-7 w-28 font-mono"
            disabled={!isKey}
            placeholder={isKey ? '按键' : '—'}
            value={isKey ? (event.key ?? '') : ''}
            onChange={event => {
              onChange({ key: event.target.value })
            }}
            onClick={stop}
          />
        )}
      </TableCell>
      <TableCell>
        <Input
          aria-label={`第 ${index + 1} 个操作 X`}
          className="h-7 w-20 font-mono"
          disabled={!hasPosition}
          placeholder="—"
          step={1}
          type="number"
          value={event.x ?? ''}
          onChange={event => {
            onChange({ x: parseNullableNumber(event.target.value, event.target.valueAsNumber) })
          }}
          onClick={stop}
        />
      </TableCell>
      <TableCell>
        <Input
          aria-label={`第 ${index + 1} 个操作 Y`}
          className="h-7 w-20 font-mono"
          disabled={!hasPosition}
          placeholder="—"
          step={1}
          type="number"
          value={event.y ?? ''}
          onChange={event => {
            onChange({ y: parseNullableNumber(event.target.value, event.target.valueAsNumber) })
          }}
          onClick={stop}
        />
      </TableCell>
      <TableCell>
        <Input
          aria-label={`第 ${index + 1} 个操作滚轮`}
          className="h-7 w-20 font-mono"
          disabled={event.kind !== 'wheel'}
          placeholder="—"
          step={120}
          type="number"
          value={event.wheel ?? ''}
          onChange={event => {
            onChange({ wheel: parseNullableNumber(event.target.value, event.target.valueAsNumber) })
          }}
          onClick={stop}
        />
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-0.5">
          <Button
            aria-label="在下方插入操作"
            className="size-7"
            size="icon-sm"
            title="在下方插入操作"
            variant="ghost"
            onClick={event => {
              event.stopPropagation()
              onInsert()
            }}
          >
            <PlusIcon />
          </Button>
          <Button
            aria-label="上移"
            className="size-7"
            disabled={!canMoveUp}
            size="icon-sm"
            variant="ghost"
            onClick={event => {
              event.stopPropagation()
              onMove(-1)
            }}
          >
            <ArrowUpIcon />
          </Button>
          <Button
            aria-label="下移"
            className="size-7"
            disabled={!canMoveDown}
            size="icon-sm"
            variant="ghost"
            onClick={event => {
              event.stopPropagation()
              onMove(1)
            }}
          >
            <ArrowDownIcon />
          </Button>
          <Button
            aria-label="删除"
            className="size-7"
            size="icon-sm"
            variant="ghost"
            onClick={event => {
              event.stopPropagation()
              onRemove()
            }}
          >
            <Trash2Icon />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  )
}

function parseNullableNumber(raw: string, value: number) {
  if (raw.trim() === '' || !Number.isFinite(value)) return null

  return Math.round(value)
}
