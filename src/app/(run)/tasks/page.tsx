'use client'

import Link from 'next/link'
import React from 'react'
import useSWR from 'swr'

import { pick } from 'es-toolkit'
import { PencilLineIcon, PlayIcon, PlusIcon, SquareIcon, TrashIcon } from 'lucide-react'
import { toast } from 'sonner'
import { useShallow } from 'zustand/shallow'

import { ScriptOutput } from '@/components/script-output'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from '@/components/ui/field'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useTaskRuns } from '@/hooks/use-task-runs'
import { useLocalStore } from '@/store/local'
import { deleteTask, fetchSavedTasks } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

export default function Page() {
  const { data: tasks, mutate } = useSWR('01a25097-aef6-744c-adea-cbd5dc1bed7c', fetchSavedTasks)
  const { activeRunId, clearRun, runs, setActiveRunId, startTask, stopRun } = useTaskRuns()
  const { selectedTaskId, setSelectedTaskId } = useLocalStore(useShallow(state => pick(state, ['selectedTaskId', 'setSelectedTaskId'])))

  const runningRuns = React.useMemo(() => runs.filter(run => run.running), [runs])

  const selected = tasks?.find(task => task.id === selectedTaskId) ?? tasks?.[0]
  const activeRun = runs.find(run => run.id === activeRunId) ?? null
  const runningSelectedRun = selected ? runs.find(run => run.running && run.taskId === selected.id) : undefined

  const selectTask = (taskId: null | number) => {
    setSelectedTaskId(taskId)

    if (taskId === null) {
      setActiveRunId(null)
      return
    }

    const run = runs.find(item => item.taskId === taskId)

    setActiveRunId(run?.id ?? null)
  }

  const selectRun = (runId: string) => {
    const run = runs.find(item => item.id === runId)

    if (!run) return

    setSelectedTaskId(run.taskId)
    setActiveRunId(run.id)
  }

  const removeSelected = async () => {
    if (!selected || !isTauriRuntime()) return

    try {
      const selectedRun = runs.find(run => run.running && run.taskId === selected.id)

      if (selectedRun) {
        await stopRun(selectedRun.id)
      }

      await deleteTask(selected.id)
      await mutate()
      setSelectedTaskId(null)
      setActiveRunId(null)
      toast.success('已删除任务')
    } catch (error) {
      toast.error(String(error))
    }
  }

  const runSelected = async () => {
    if (!selected || !isTauriRuntime()) return

    await startTask({ id: selected.id, title: selected.title })
  }

  return (
    <div className="grid h-full grid-cols-[20rem_1fr] gap-4">
      <div className="flex h-full flex-col gap-4">
        {runningRuns.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>运行任务</CardTitle>
              <CardDescription>{runningRuns.length} 个任务正在运行</CardDescription>
            </CardHeader>
            <CardContent className="-m-1 max-h-56 overflow-hidden **:data-[slot=scroll-area-scrollbar]:py-1">
              <ScrollArea className="h-full *:scroll-fade-y">
                <RadioGroup className="p-1" value={runningRuns.some(run => run.id === activeRunId) ? activeRunId : null} onValueChange={selectRun}>
                  {runningRuns.map(run => (
                    <FieldLabel key={run.id}>
                      <Field orientation="horizontal">
                        <FieldContent>
                          <FieldTitle>{run.title}</FieldTitle>
                          <FieldDescription>运行中</FieldDescription>
                        </FieldContent>
                        <RadioGroupItem value={run.id} />
                      </Field>
                    </FieldLabel>
                  ))}
                </RadioGroup>
              </ScrollArea>
            </CardContent>
          </Card>
        )}

        <Card className="grow">
          <CardHeader>
            <CardTitle>任务列表</CardTitle>
            <CardAction>
              <Button nativeButton={false} render={<Link href="/scripts" prefetch={false} />} size="sm" variant="secondary">
                <PlusIcon /> 新增任务
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="-m-1 overflow-hidden **:data-[slot=scroll-area-scrollbar]:py-1">
            {tasks?.length === 0 ? (
              <p className="px-2 py-1 text-sm text-muted-foreground">还没有保存的任务，去「脚本」页保存一个</p>
            ) : (
              <ScrollArea className="h-full *:scroll-fade-y">
                <RadioGroup
                  className="p-1"
                  value={selected ? selected.id : null}
                  onValueChange={value => {
                    selectTask(value ? Number(value) : null)
                  }}
                >
                  {tasks?.map(task => (
                    <FieldLabel key={task.id}>
                      <Field orientation="horizontal">
                        <FieldContent>
                          <FieldTitle>{task.title}</FieldTitle>
                          <FieldDescription>{task.description}</FieldDescription>
                        </FieldContent>
                        <RadioGroupItem value={task.id} />
                      </Field>
                    </FieldLabel>
                  ))}
                </RadioGroup>
              </ScrollArea>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{selected?.title ?? '未选中任务'}</CardTitle>
          <CardDescription>{selected ? selected.description : '从左侧选择任务查看详情'}</CardDescription>
          {selected && (
            <CardAction className="flex gap-2">
              <Dialog>
                <DialogTrigger
                  render={
                    <Button variant="destructive">
                      <TrashIcon /> 删除
                    </Button>
                  }
                />
                <DialogContent showCloseButton={false}>
                  <DialogHeader>
                    <DialogTitle>删除任务</DialogTitle>
                    <DialogDescription>任务会从数据库里移除，且无法撤销。</DialogDescription>
                  </DialogHeader>
                  <DialogFooter>
                    <DialogClose
                      render={
                        <Button
                          variant="destructive"
                          onClick={() => {
                            void removeSelected()
                          }}
                        >
                          <TrashIcon /> 删除
                        </Button>
                      }
                    />
                    <DialogClose render={<Button className="w-32" variant="outline" />}>取消</DialogClose>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <Button nativeButton={false} render={<Link href={`/scripts?id=${selected.id}`} prefetch={false} />}>
                <PencilLineIcon /> 编辑
              </Button>

              {runningSelectedRun ? (
                <Button
                  variant="destructive"
                  onClick={() => {
                    void stopRun(runningSelectedRun.id)
                  }}
                >
                  <SquareIcon /> 停止任务
                </Button>
              ) : (
                <Button
                  onClick={() => {
                    void runSelected()
                  }}
                >
                  <PlayIcon /> 运行任务
                </Button>
              )}
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="no-scrollbar grid h-full scroll-fade-y gap-2 overflow-y-auto">
          {activeRun && (activeRun.running || activeRun.logs.length > 0) && (
            <ScriptOutput
              logs={activeRun.logs}
              running={activeRun.running}
              onClear={() => {
                clearRun(activeRun.id)
              }}
            />
          )}
        </CardContent>
      </Card>
    </div>
  )
}
