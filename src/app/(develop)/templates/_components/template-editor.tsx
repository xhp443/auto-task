'use client'

import React from 'react'

import { ListRestartIcon, PlayIcon, SaveCheckIcon, SavePlusIcon, SquareIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'

import { MonacoVscode, type MonacoVSCodeRef } from '@/components/monaco-vscode'
import { ScriptOutput } from '@/components/script-output'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useScriptRunner } from '@/hooks/use-script-runner'
import { resetTemplate, saveTemplate } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

import { resetEditor } from '../../scripts/_utils/editor'

interface TemplateEditorProps {
  template?: Invoke.PreparedTemplate
  templateId: null | number
  onRemove: (id: number) => Promise<void>
  onSaved: (template: Invoke.Template) => Promise<void>
}
export function TemplateEditor({ template, templateId, onRemove, onSaved }: TemplateEditorProps) {
  const [name, setName] = React.useState(template?.name ?? '')
  const [description, setDescription] = React.useState(template?.description ?? '')
  const [saving, setSaving] = React.useState(false)

  const editorRef = React.useRef<MonacoVSCodeRef>(null)

  const { clear, logs, running, runTemplate, stop } = useScriptRunner()

  const save = async () => {
    const editor = editorRef.current?.editor
    if (!editor || !isTauriRuntime()) return

    const trimmedName = name.trim()
    if (!trimmedName) {
      toast.error('请填写模板名称')
      return
    }

    setSaving(true)

    try {
      await editor.getAction('editor.action.formatDocument')?.run()

      const saved = await saveTemplate(templateId, trimmedName, description.trim(), editor.getValue())
      setName(saved.name)
      setDescription(saved.description)

      await onSaved(saved)
    } catch (error) {
      toast.error(String(error))
    } finally {
      setSaving(false)
    }
  }

  const resetToTemplate = async () => {
    const editor = editorRef.current?.editor
    if (!editor || !template || !isTauriRuntime()) return

    try {
      const content = await resetTemplate(template.path)
      resetEditor(editor, content)
      toast.success('已重置为模板')
    } catch (error) {
      toast.error(String(error))
    }
  }

  const runCurrent = () => {
    const editor = editorRef.current?.editor
    if (!editor || !template) return

    void runTemplate(template.path, editor.getValue())
  }

  const moduleName = name.trim() || '模块名'

  return (
    <Card>
      <CardHeader>
        <CardTitle>{name.trim() || (templateId === null ? '新建模板' : '未命名模板')}</CardTitle>
        <CardDescription>保存可在脚本中通过 from templates.{moduleName} import ... 导入</CardDescription>
        <CardAction className="flex flex-wrap justify-end gap-2">
          {template?.id && (
            <Dialog>
              <DialogTrigger
                render={
                  <Button aria-label={`删除模板 ${template.name}`} variant="destructive">
                    <Trash2Icon /> 删除
                  </Button>
                }
              />
              <DialogContent showCloseButton={false}>
                <DialogHeader>
                  <DialogTitle>删除模板</DialogTitle>
                  <DialogDescription>模板「{template.name}」会从数据库和 python/templates 目录移除，且无法撤销。</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose
                    render={
                      <Button
                        variant="destructive"
                        onClick={() => {
                          void onRemove(template.id!)
                        }}
                      >
                        <Trash2Icon /> 删除
                      </Button>
                    }
                  />
                  <DialogClose render={<Button className="w-32" variant="outline" />}>取消</DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}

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
                <DialogTitle>重置模板</DialogTitle>
                <DialogDescription>当前内容会被默认模板覆盖，且无法撤销。</DialogDescription>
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
            disabled={saving}
            onClick={() => {
              void save()
            }}
          >
            {templateId === null ? <SavePlusIcon /> : <SaveCheckIcon />}
            {templateId === null ? '创建' : '更新'}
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
            <Button onClick={runCurrent}>
              <PlayIcon /> 运行测试
            </Button>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="grid h-full min-h-0 grid-rows-[auto_1fr] gap-3">
        <div className="flex gap-2">
          <Field className="w-64">
            <FieldLabel htmlFor="template-name">
              模板名称 <span className="text-destructive">*</span>
            </FieldLabel>
            <Input
              required
              autoComplete="off"
              className="truncate"
              id="template-name"
              placeholder="例如：ui_helpers"
              value={name}
              onChange={event => {
                setName(event.target.value)
              }}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="template-description">说明</FieldLabel>
            <Input
              autoComplete="off"
              className="truncate"
              id="template-description"
              placeholder="可选，描述这个模板的用途"
              value={description}
              onChange={event => {
                setDescription(event.target.value)
              }}
            />
          </Field>
        </div>

        <MonacoVscode actionsRef={editorRef} filePath={template?.path} language="python" value={template?.content ?? ''} />

        {(running || logs.length > 0) && <ScriptOutput logs={logs} running={running} onClear={clear} />}
      </CardContent>
    </Card>
  )
}
