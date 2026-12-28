'use client'

import type { ScriptFunction } from './_utils/types'

import React from 'react'
import useSWR from 'swr'

import { ListRestartIcon, PlayIcon, SaveCheckIcon, SavePlusIcon, SearchIcon, SquareIcon, XIcon } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'

import { MonacoVscode, type MonacoVSCodeRef } from '@/components/monaco-vscode'
import { ScriptOutput } from '@/components/script-output'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { useScriptRunner } from '@/hooks/use-script-runner'
import { newScript, openTask, resetScript, saveTask } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

import { ScriptForm } from './_components/script-form'
import { ScriptTree } from './_components/script-tree'
import { FUNCTION_CATEGORIES } from './_utils/catalog'
import { insertCodeAtCursor, resetEditor } from './_utils/editor'

export default function Page() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const [search, setSearch] = React.useState('')
  const [open, setOpen] = React.useState(false)
  const [script, setScript] = React.useState<null | ScriptFunction>(null)

  const editorRef = React.useRef<MonacoVSCodeRef>(null)

  // 带 ?id= 时从数据库加载该任务到编辑器；没有参数时新建并重置为模板内容
  const taskId = Number(searchParams.get('id')) || null

  const { clear, logs, run, running, stop } = useScriptRunner()
  const { data: task, mutate: setTask } = useSWR([taskId, '01a250d2-f383-73be-a2cc-f0647dcd3041'], ([id]) => {
    return id ? openTask(id) : newScript()
  })

  const visibleCategories = React.useMemo(() => {
    if (search.length === 0) {
      return FUNCTION_CATEGORIES
    }

    return FUNCTION_CATEGORIES.map(item => ({
      ...item,
      functions: item.functions.filter(fn => fn.name.includes(search) || fn.keywords?.some(keyword => keyword.includes(search)))
    }))
  }, [search])

  const resetToTemplate = async () => {
    if (!isTauriRuntime()) return

    try {
      const content = await resetScript()
      const editor = editorRef.current?.editor

      if (editor) {
        resetEditor(editor, content)
      }

      await setTask(previous => (previous ? { ...previous, content } : previous), false)
      toast.success('已重置为模板')
    } catch (error) {
      toast.error(String(error))
    }
  }

  const saveScript = async () => {
    const editor = editorRef.current?.editor

    if (!editor || !isTauriRuntime()) return

    try {
      await editor.getAction('editor.action.formatDocument')?.run()

      const task = await saveTask(editor.getValue(), taskId)

      if (taskId) {
        await setTask(prev => (prev ? { ...prev, title: task.title } : prev), false)
        toast.success(`已更新任务「${task.title}」`)
      } else {
        router.replace(`/scripts?id=${task.id}`)
        toast.success(`已保存任务「${task.title}」`)
      }
    } catch (error) {
      toast.error(String(error))
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        onOpenChangeComplete={newOpen => {
          if (newOpen) return
          setScript(null)
        }}
      >
        <DialogContent
          finalFocus={() => {
            editorRef.current?.editor?.getDomNode() ?? null
          }}
        >
          {script && (
            <ScriptForm
              key={script.id}
              script={script}
              onSubmit={code => {
                const editor = editorRef.current?.editor
                if (!editor) return

                insertCodeAtCursor(editor, code)
                setOpen(false)
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <div className="grid h-full grid-cols-[12rem_1fr] gap-4">
        <Card>
          <CardHeader>
            <CardTitle>功能</CardTitle>
            <CardDescription>点击即可插入到光标处</CardDescription>
          </CardHeader>
          <CardContent className="-my-1 grid grid-rows-[auto_1fr] gap-3 overflow-hidden py-1">
            <InputGroup>
              <InputGroupInput
                autoComplete="off"
                placeholder="搜索功能"
                value={search}
                onChange={event => {
                  setSearch(event.target.value.trim())
                }}
              />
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

            <div className="-m-1 no-scrollbar scroll-fade-b overflow-y-auto p-1">
              <ScriptTree
                defaultOpenIndex={[[0]]}
                forceOpenAll={search.length > 0 || undefined}
                items={visibleCategories}
                onClick={item => {
                  setScript(item)
                  setOpen(true)
                }}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{task?.title ?? '新建任务'}</CardTitle>
            <CardDescription>保存时自动格式化</CardDescription>
            <CardAction className="flex gap-2">
              <Dialog>
                <DialogTrigger
                  render={
                    <Button variant="secondary">
                      <ListRestartIcon /> 重置
                    </Button>
                  }
                />
                <DialogContent showCloseButton={false}>
                  <DialogHeader>
                    <DialogTitle>重置任务</DialogTitle>
                    <DialogDescription>当前内容会被模板覆盖，且无法撤销。</DialogDescription>
                  </DialogHeader>
                  <DialogFooter>
                    <DialogClose
                      render={
                        <Button
                          variant="destructive"
                          onClick={() => {
                            void resetToTemplate()
                          }}
                        >
                          <ListRestartIcon /> 重置
                        </Button>
                      }
                    />
                    <DialogClose render={<Button className="w-32" variant="outline" />}>取消</DialogClose>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
              <Button
                onClick={() => {
                  void saveScript()
                }}
              >
                {taskId ? <SaveCheckIcon /> : <SavePlusIcon />}
                {taskId ? '更新' : '创建'}
              </Button>
              {running ? (
                <Button
                  variant="destructive"
                  onClick={() => {
                    void stop()
                  }}
                >
                  <SquareIcon /> 停止测试
                </Button>
              ) : (
                <Button
                  onClick={() => {
                    const editor = editorRef.current?.editor
                    if (!editor) return

                    void run(editor.getValue())
                  }}
                >
                  <PlayIcon /> 运行测试
                </Button>
              )}
            </CardAction>
          </CardHeader>
          <CardContent className="grid h-full min-h-0 gap-3">
            {task && <MonacoVscode key={task.path} actionsRef={editorRef} filePath={task.path || undefined} language="python" value={task.content} />}

            {(running || logs.length > 0) && <ScriptOutput logs={logs} running={running} onClear={clear} />}
          </CardContent>
        </Card>
      </div>
    </>
  )
}
