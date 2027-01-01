'use client'

import Link from 'next/link'
import React from 'react'
import useSWR from 'swr'

import { cn } from 'cn'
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
import { Spinner } from '@/components/ui/spinner'
import { useTaskRuns } from '@/hooks/use-task-runs'
import { useLocalStore } from '@/store/local'
import { deleteTask, fetchSavedTasks } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

import { TaskForm } from './_components/task-form'

export default function Page() {
  const { data: tasks = [], mutate } = useSWR('01a25097-aef6-744c-adea-cbd5dc1bed7c', fetchSavedTasks)
  const { activeRunId, clearRun, runs, setActiveRunId, startTask, stopRun } = useTaskRuns()
  const { selectedTaskId, setSelectedTaskId, setTaskValue, taskValues } = useLocalStore(
    useShallow(state => pick(state, ['selectedTaskId', 'setSelectedTaskId', 'setTaskValue', 'taskValues']))
  )

  const runningTaskIds = React.useMemo(() => new Set(runs.filter(run => run.running).map(run => run.taskId)), [runs])

  // 正在运行的任务置顶，其余保持原来的顺序
  const sortedTasks = React.useMemo(
    () => [...tasks].sort((a, b) => Number(runningTaskIds.has(b.id)) - Number(runningTaskIds.has(a.id))),
    [runningTaskIds, tasks]
  )

  const selected = tasks.find(task => task.id === selectedTaskId) ?? tasks[0]
  const activeRun = runs.find(run => run.id === activeRunId) ?? null
  const runningSelectedRun = selected ? runs.find(run => run.running && run.taskId === selected.id) : undefined
  const selectedValues = selected ? (taskValues[selected.id] ?? {}) : {}
  const showOutput = activeRun && (activeRun.running || activeRun.logs.length > 0)

  const selectTask = (taskId: null | number) => {
    setSelectedTaskId(taskId)

    if (taskId === null) {
      setActiveRunId(null)
      return
    }

    const run = runs.find(item => item.taskId === taskId)

    setActiveRunId(run?.id ?? null)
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

    const values = collectTaskValues(selected.fields, selectedValues)
    const missing = selected.fields.find(field => field.required && isEmptyValue(values[field.key]))

    if (missing) {
      toast.error(`请填写「${missing.label}」`)
      return
    }

    await startTask({ id: selected.id, title: selected.title }, values)
  }

  return (
    <div className="grid h-full grid-cols-[20rem_1fr] gap-4">
      <Card>
        <CardHeader>
          <CardTitle>任务列表</CardTitle>
          <CardAction>
            <Button nativeButton={false} render={<Link href="/scripts" prefetch={false} />} size="sm" variant="secondary">
              <PlusIcon /> 新增任务
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="-m-1 overflow-hidden **:data-[slot=scroll-area-scrollbar]:py-1">
          {tasks.length === 0 ? (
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
                {sortedTasks.map(task => (
                  <FieldLabel key={task.id}>
                    <Field orientation="horizontal">
                      <FieldContent>
                        <FieldTitle>
                          {task.title}
                          {runningTaskIds.has(task.id) && <Spinner />}
                        </FieldTitle>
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
        <CardContent className="flex h-full min-h-0 flex-col gap-4">
          {selected && selected.fields.length > 0 && (
            <TaskForm
              key={selected.id}
              className={cn('max-h-full', {
                'max-h-1/3': showOutput,
                'xl:w-1/2 xl:*:data-[slot=field-group]:grid-cols-1': selected.fields.length === 1
              })}
              fields={selected.fields}
              values={selectedValues}
              onChange={(key, value) => {
                setTaskValue(selected.id, key, value)
              }}
            />
          )}

          {showOutput && (
            <ScriptOutput
              className="h-auto min-h-60"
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

/**
 * 汇总任务表单要发给脚本的内容：当前填写的值优先，没填的用字段默认值
 */
function collectTaskValues(fields: readonly Invoke.TaskField[], stored: Record<string, Invoke.TaskFieldValue>) {
  const values: Record<string, Invoke.TaskFieldValue> = {}

  for (const field of fields) {
    const value = stored[field.key] ?? field.default

    if (value !== undefined) {
      values[field.key] = value
    }
  }

  return values
}

function isEmptyValue(value: unknown) {
  return value === undefined || value === null || value === ''
}
