'use client'

import type { EventPatch, MacroInputEvent } from './event-row'

import React from 'react'

import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table'

import { EventRow } from './event-row'

interface EventTableProps {
  activeIndex: null | number
  events: MacroInputEvent[]
  onChange: (index: number, patch: EventPatch) => void
  onInsert: (index: number) => void
  onMove: (index: number, offset: -1 | 1) => void
  onRemove: (index: number) => void
  onSelect: (index: number) => void
}

export function EventTable({ activeIndex, events, onChange, onInsert, onMove, onRemove, onSelect }: EventTableProps) {
  const activeRowRef = React.useRef<React.ComponentRef<'tr'>>(null)

  // 视频播放或拖动进度时，把当前高亮的操作滚进可视区域
  React.useEffect(() => {
    activeRowRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeIndex])

  return (
    <div className="min-h-0 flex-1 overflow-hidden rounded-md border *:data-[slot=table-container]:h-full *:data-[slot=table-container]:overflow-auto">
      <Table>
        <TableHeader className="sticky top-0 z-10 bg-card">
          <TableRow>
            <TableHead className="w-24">时间（ms）</TableHead>
            <TableHead className="w-32">类型</TableHead>
            <TableHead className="w-32">按键 / 按钮</TableHead>
            <TableHead className="w-24">X</TableHead>
            <TableHead className="w-24">Y</TableHead>
            <TableHead className="w-24">滚轮</TableHead>
            <TableHead className="w-36 text-center">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {events.map((event, index) => (
            <EventRow
              key={index}
              active={activeIndex === index}
              canMoveDown={index < events.length - 1}
              canMoveUp={index > 0}
              event={event}
              index={index}
              rowRef={activeIndex === index ? activeRowRef : undefined}
              onChange={patch => {
                onChange(index, patch)
              }}
              onInsert={() => {
                onInsert(index)
              }}
              onMove={offset => {
                onMove(index, offset)
              }}
              onRemove={() => {
                onRemove(index)
              }}
              onSelect={() => {
                onSelect(index)
              }}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
