'use client'

import type { ScriptLogEntry } from '@/hooks/use-script-runner'

import React from 'react'

import { cn } from 'cn'
import { XIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'

interface ScriptOutputProps {
  className?: string
  logs: readonly ScriptLogEntry[]
  running: boolean
  onClear: () => void
}

export function ScriptOutput({ className, logs, running, onClear }: ScriptOutputProps) {
  const bottomRef = React.useRef<React.ComponentRef<'div'>>(null)

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'nearest' })
  }, [logs])

  return (
    <div className={cn('flex h-52 flex-col overflow-hidden rounded-md border bg-muted/40 contain-content', className)}>
      <div className="flex items-center justify-between border-b px-2 py-0.5">
        <span className="text-xs font-bold">输出</span>
        <Button aria-label="清空输出" disabled={running} size="icon-xs" variant="ghost" onClick={onClear}>
          <XIcon />
        </Button>
      </div>
      <div className="scroll-fade-y scrollbar-thin overflow-y-auto px-2 py-1 font-mono text-xs leading-relaxed">
        {logs.map(entry => (
          <div
            key={entry.id}
            className={cn(
              'break-all whitespace-pre-wrap',
              entry.stream === 'stderr' && 'text-destructive',
              entry.stream === 'system' && 'text-muted-foreground'
            )}
          >
            {entry.text}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  )
}
