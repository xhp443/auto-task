'use client'

import React from 'react'
import useSWR from 'swr'

import { pick } from 'es-toolkit'
import { PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { useShallow } from 'zustand/shallow'

import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useLocalStore } from '@/store/local'
import { deleteTemplate, fetchTemplates, newTemplate, openTemplate } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

import { TemplateEditor } from './_components/template-editor'

export default function Page() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const [search, setSearch] = React.useState('')
  // 每次点「新增模板」都加一，用来重新拉一份默认模板内容
  const [draftId, setDraftId] = React.useState(0)

  const { selectedTemplateId, setSelectedTemplateId } = useLocalStore(
    useShallow(state => pick(state, ['selectedTemplateId', 'setSelectedTemplateId']))
  )

  const routeTemplateId = Number(searchParams.get('id')) || null
  const templateId = routeTemplateId ?? selectedTemplateId ?? null

  const { data: templates, mutate: mutateTemplates } = useSWR('01a28aa3-ca2c-7323-a661-8a23b2535482', fetchTemplates)
  const { data: template, mutate: mutateTemplate } = useSWR([templateId ?? `new-${draftId}`, '01a28aa4-1317-77dc-8ef5-a9feb0152e71'], ([id]) => {
    return typeof id === 'number' ? openTemplate(id) : newTemplate()
  })

  const visibleTemplates = React.useMemo(() => {
    const list = templates ?? []

    if (search.length === 0) {
      return list
    }

    const keyword = search.toLowerCase()
    return list.filter(item => item.name.toLowerCase().includes(keyword) || item.description.toLowerCase().includes(keyword))
  }, [templates, search])

  React.useEffect(() => {
    if (routeTemplateId === null) return
    setSelectedTemplateId(routeTemplateId)
  }, [routeTemplateId, setSelectedTemplateId])

  const startNewTemplate = () => {
    setSelectedTemplateId(null)
    setDraftId(value => value + 1)
    router.replace('/templates')
  }

  const removeTemplate = async (id: number) => {
    if (!isTauriRuntime()) return

    try {
      await deleteTemplate(id)
      await mutateTemplates()

      if (id === templateId) {
        startNewTemplate()
      }

      toast.success('已删除模板')
    } catch (error) {
      toast.error(String(error))
    }
  }

  return (
    <div className="grid h-full grid-cols-[20rem_1fr] gap-4">
      <Card>
        <CardHeader>
          <CardTitle>模板列表</CardTitle>
          <CardDescription>点击选择要编辑的模板</CardDescription>
          <CardAction>
            <Button size="sm" variant="secondary" onClick={startNewTemplate}>
              <PlusIcon /> 新增模板
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="-my-1 grid h-full grid-rows-[auto_1fr] gap-3 overflow-hidden py-1">
          <InputGroup>
            <InputGroupInput autoComplete="off" placeholder="搜索模板" value={search} onChange={event => setSearch(event.target.value.trim())} />
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                aria-label="取消搜索"
                hidden={search.length === 0}
                size="icon-xs"
                onClick={() => {
                  setSearch('')
                }}
              >
                <XIcon />
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>

          {visibleTemplates.length === 0 ? (
            <p className="px-2 py-1 text-center text-sm text-muted-foreground">
              {templates && templates.length > 0 ? '没有匹配的模板' : '还没有模板'}
            </p>
          ) : (
            <ScrollArea className="-m-1 h-full *:scroll-fade-y **:data-[slot=scroll-area-scrollbar]:py-1">
              <RadioGroup
                className="p-1"
                value={templateId}
                onValueChange={value => {
                  if (!value) return
                  router.replace(`/templates?id=${Number(value)}`)
                }}
              >
                {visibleTemplates.map(item => (
                  <FieldLabel key={item.id}>
                    <Field orientation="horizontal">
                      <FieldContent>
                        <FieldTitle className="break-all">{item.name}</FieldTitle>
                        <FieldDescription>{item.description}</FieldDescription>
                      </FieldContent>
                      <RadioGroupItem value={item.id} />
                    </Field>
                  </FieldLabel>
                ))}
              </RadioGroup>
            </ScrollArea>
          )}
        </CardContent>
      </Card>

      {template && (
        <TemplateEditor
          key={template.id ?? `new-${draftId}`}
          template={template}
          templateId={templateId}
          onRemove={removeTemplate}
          onSaved={async saved => {
            await mutateTemplates()

            if (templateId) {
              await mutateTemplate()
              toast.success(`已更新模板「${saved.name}」`)
            } else {
              router.replace(`/templates?id=${saved.id}`)
              toast.success(`已保存模板「${saved.name}」`)
            }
          }}
        />
      )}
    </div>
  )
}
