'use client'

import type { FunctionCategory, ScriptFunction } from '../_utils/types'

import React from 'react'

import { isEqual } from 'es-toolkit'
import { ChevronRightIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'

interface ScriptTreeContext {
  defaultOpenIndex?: readonly number[][]
  forceOpenAll?: boolean
  onClick?: (item: ScriptFunction) => void
}

interface ScriptTreeProps {
  defaultOpenIndex?: readonly number[][]
  forceOpenAll?: boolean
  items: readonly (FunctionCategory | ScriptFunction)[]
  onClick?: (item: ScriptFunction) => void
}

const ScriptTreeContext = React.createContext<ScriptTreeContext>(null!)

export function ScriptTree({ defaultOpenIndex, forceOpenAll, items, onClick }: ScriptTreeProps) {
  return (
    <ScriptTreeContext value={{ defaultOpenIndex, forceOpenAll, onClick }}>
      {items.map((item, index) => (
        <ScriptTreeItem key={item.id} index={[index]} item={item} />
      ))}
    </ScriptTreeContext>
  )
}

function ScriptTreeItem({ index, item }: { index: readonly number[]; item: FunctionCategory | ScriptFunction }) {
  const { defaultOpenIndex, forceOpenAll, onClick } = React.use(ScriptTreeContext)

  const [open, setOpen] = React.useState(defaultOpenIndex?.some(_index => isEqual(_index, index)) ?? false)

  if ('buildCode' in item) {
    return (
      <Button
        className="w-full justify-start text-foreground/80"
        size="sm"
        variant="ghost"
        onClick={() => {
          onClick?.(item)
        }}
      >
        {item.name}
      </Button>
    )
  }

  if (!item.functions.length) return null

  return (
    <Collapsible className="relative has-focus-within:z-10" disabled={forceOpenAll} open={forceOpenAll ?? open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        render={
          <Button className="group w-full justify-start" size="sm" variant="ghost">
            <ChevronRightIcon className="transition-transform group-data-panel-open:rotate-90" />
            <item.icon />
            <span className="tabular-nums">
              {item.name} ({item.functions.length})
            </span>
          </Button>
        }
      />
      <CollapsibleContent className="my-1 ml-[17.5px] border-l border-dashed pl-1">
        {item.functions.map((_item, _index) => (
          <ScriptTreeItem key={_item.id} index={[...index, _index]} item={_item} />
        ))}
      </CollapsibleContent>
    </Collapsible>
  )
}
