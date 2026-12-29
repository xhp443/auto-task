'use client'

import './index.css'

import type { editor } from 'monaco-editor'

import React from 'react'

import { cn } from 'cn'
import { delay } from 'es-toolkit'
import { useTheme } from 'next-themes'

import { lazyAsync } from '@/utils/lazy'
import { isTauriRuntime } from '@/utils/tauri'

import { initMonacoVscode, type MonacoVscode, type MonacoVscodeApi } from './init'
import { ensurePythonLanguageClient, ensureRuffLanguageClient } from './lsp/client'
import { registerSemanticTokensBridge } from './lsp/semantic-tokens'
import { applyEditorTheme, DEFAULT_THEMES, type EditorThemeId } from './themes'

export interface MonacoVscodeProps extends React.ComponentProps<'div'> {
  actionsRef?: React.RefObject<MonacoVSCodeRef | null>
  /**
   * 绑定到真实的磁盘文件
   *
   * 语言服务器按文件路径匹配项目配置，只有真实路径才能解析项目内的导入
   * （`autotask`、用户自建包）。缺省时用 `tmp:` 内存模型。
   */
  filePath?: string
  language: string
  options?: Omit<editor.IStandaloneEditorConstructionOptions, 'language' | 'model' | 'theme' | 'value'>
  /** [暗色主题，亮色主题] */
  themes?: [EditorThemeId, EditorThemeId]
  /** 是否禁用默认样式 */
  unstyled?: boolean
  value?: string
  onInit?: (monaco: MonacoVscode, language: string) => void
  onValueChange?: (value: string) => void
}

export interface MonacoVSCodeRef {
  editor?: editor.IStandaloneCodeEditor
}

export function MonacoVscode({
  actionsRef: ref,
  className,
  filePath,
  language,
  options,
  themes = DEFAULT_THEMES,
  unstyled,
  value,
  onInit,
  onValueChange,
  ...props
}: MonacoVscodeProps) {
  const [isMounted, setIsMounted] = React.useState(false)

  const containerRef = React.useRef<React.ComponentRef<'div'>>(null)
  const monacoRef = React.useRef<MonacoVscode>(undefined)
  const editorRef = React.useRef<editor.IStandaloneCodeEditor>(undefined)
  const modelRef = React.useRef<editor.ITextModel>(undefined)
  const referenceRef = React.useRef<Awaited<ReturnType<MonacoVscodeApi['createModelReference']>> | undefined>(undefined)
  const syncingRef = React.useRef(false) // 防止外部更新 value 时触发 onChange

  const { resolvedTheme } = useTheme()
  const theme = themes[resolvedTheme === 'dark' ? 0 : 1]
  // 初始化是长任务，主题可能在编辑器创建前才由 next-themes 解析出来，用 ref 拿最新值
  const themeRef = React.useRef(theme)

  React.useImperativeHandle(
    ref,
    () => ({
      get editor() {
        return editorRef.current
      }
    }),
    []
  )

  // 初始化 Monaco 与编辑器实例
  React.useEffect(() => {
    let disposed = false

    const run = async () => {
      try {
        const { createModelReference, monaco } = await initMonacoVscode()

        if (disposed || !containerRef.current) return

        monacoRef.current = monaco

        onInit?.(monaco, language)

        if (disposed || !containerRef.current) return

        // 两种模型：
        // - `tmp:` 内存模型，路径无盘符/大小写问题，但语言服务器拿不到项目配置
        // - `file:` 真实文件，语言服务器按路径匹配 `pyproject.toml`，才能解析项目内的导入
        const modelUri = filePath ? monaco.Uri.file(toUriPath(filePath)) : monaco.Uri.parse(`tmp:/scripts/editor-${createModelId()}.${language}`)

        // 模型必须登记在 VSCode 模型服务里，否则点击编辑器时会被服务层回收。
        // 绑定真实文件时不传内容，让文件服务从磁盘读取，内容因此与磁盘一致。
        const reference = filePath ? await createModelReference(modelUri) : await createModelReference(modelUri, value ?? '')

        if (disposed || !containerRef.current) {
          reference.dispose()
          return
        }

        const model = reference.object.textEditorModel

        if (!model) {
          reference.dispose()
          return
        }

        // 文件模型可能命中模型服务的缓存（上一次挂载留下的缓冲区），用最新的内容覆盖一次
        if (value !== undefined && model.getValue() !== value) {
          model.setValue(value)
        }

        monaco.editor.setModelLanguage(model, language)

        // 主题应用是异步的，等它生效后再创建编辑器，否则首帧会用默认配色渲染。
        // 主题服务万一卡住也不能一直等，超时后先创建，主题稍后会自己补上
        const currentTheme = themeRef.current

        await Promise.race([
          applyEditorTheme(currentTheme).catch(error => {
            console.error('[monaco] 主题应用失败', error)
          }),
          delay(1000)
        ])

        // 字体没加载完就渲染，行高会按回退字体算，之后也不会自己重算
        await document.fonts.ready

        if (disposed || !containerRef.current) return

        const instance = monaco.editor.create(containerRef.current, {
          automaticLayout: true,
          // 悬停提示这类溢出浮层用 fixed 定位，才不会被外层的 overflow-hidden 裁掉
          fixedOverflowWidgets: true,
          ...options,
          model,
          theme: currentTheme
        })

        referenceRef.current = reference
        modelRef.current = model
        editorRef.current = instance

        instance.onDidChangeModelContent(() => {
          if (syncingRef.current) return

          onValueChange?.(instance.getValue())
        })

        // 失去焦点时保存。保存走 VSCode 的文本文件服务，`editor.formatOnSave` 才会被执行
        instance.onDidBlurEditorWidget(() => {
          void saveOnBlur(instance)
        })

        if (language === 'python' && isTauriRuntime()) {
          // 语言服务全局复用，注册结果跟着客户端生命周期走，不随组件卸载回收
          void ensurePythonLanguageClient(path => monaco.Uri.file(toUriPath(path)))
            .then(client => registerSemanticTokensBridge(monaco, client, language))
            .catch(error => console.error('[lsp:python] 启动失败', error))

          // ruff 提供 lint 诊断、修复与格式化；格式化只保留它一个，避免「多个格式化程序」
          void ensureRuffLanguageClient(path => monaco.Uri.file(toUriPath(path))).catch(error => console.error('[lsp:ruff] 启动失败', error))
        }

        // 编辑器自己的字体（codicon 等）可能创建后才开始加载，等字体就绪再重新量一次，
        // 最后等两帧确保样式都上好了再撤掉遮罩
        await document.fonts.ready

        monaco.editor.remeasureFonts()
        instance.layout()

        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

        if (disposed) return

        setIsMounted(true)
      } catch (error) {
        console.error('[monaco] 初始化失败', error)
      }
    }

    void run()

    return () => {
      disposed = true

      editorRef.current?.dispose()
      referenceRef.current?.dispose()

      editorRef.current = undefined
      modelRef.current = undefined
      referenceRef.current = undefined
    }
    // 初始化只执行一次，使用最新的 props
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 同步外部内容与语言
  React.useEffect(() => {
    const monaco = monacoRef.current
    const model = modelRef.current

    if (!monaco || !model) return

    syncingRef.current = true

    try {
      if (value !== undefined && model.getValue() !== value) {
        model.setValue(value)
      }

      if (model.getLanguageId() !== language) {
        monaco.editor.setModelLanguage(model, language)
      }
    } finally {
      syncingRef.current = false
    }
  }, [value, language])

  // 同步主题
  React.useEffect(() => {
    themeRef.current = theme

    if (!monacoRef.current) return

    void applyEditorTheme(theme).catch(error => {
      console.error('[monaco] 主题应用失败', error)
    })
  }, [theme])

  return (
    <div
      className={cn(
        'relative h-full min-h-0 overflow-hidden *:rounded-[inherit]',
        !unstyled && [
          'rounded-md border border-input transition-[color,box-shadow]',
          // 'has-[.focused]:border-ring has-[.focused]:ring-3 has-[.focused]:ring-ring/50',
          'aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20',
          'dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40'
        ],
        className
      )}
      data-slot="monaco-vscode"
      {...props}
    >
      <div
        ref={containerRef}
        className="size-full"
        onKeyDown={event => {
          if (event.key.toLowerCase() === 's' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
          }
        }}
      />

      {!isMounted && (
        <div className="absolute inset-0 flex items-center justify-center bg-muted" data-slot="monaco-vscode-loading">
          加载中…
        </div>
      )}
    </div>
  )
}

async function runFormatAction(instance: editor.IStandaloneCodeEditor) {
  try {
    await instance.getAction('editor.action.formatDocument')?.run()
  } catch (error) {
    console.error('[monaco] 格式化失败', error)
  }
}

/**
 * 失去焦点时保存
 */
async function saveOnBlur(instance: editor.IStandaloneCodeEditor) {
  const model = instance.getModel()

  if (!model || !isTauriRuntime()) return

  if (model.uri.scheme !== 'file') {
    if (model.getLanguageId() === 'python') {
      await runFormatAction(instance)
    }

    return
  }

  try {
    const [{ SaveReason }, textFileService] = await Promise.all([
      import('@codingame/monaco-vscode-api/vscode/vs/workbench/common/editor'),
      getTextFileService()
    ])

    await textFileService.save(model.uri, { reason: SaveReason.EXPLICIT })
  } catch (error) {
    console.error('[monaco] 保存失败', error)
  }
}

/**
 * 文本文件服务要在 monaco-vscode-api 初始化之后才能取，所以懒加载
 */
const getTextFileService = lazyAsync(async () => {
  const { getService, ITextFileService } = await import('@codingame/monaco-vscode-api')

  return getService(ITextFileService)
})

/**
 * Windows 路径转成 URI 可用的形式
 */
function toUriPath(path: string) {
  return path.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_match, drive: string) => `${drive.toLowerCase()}:`)
}

let modelSequence = 0

/**
 * 每个编辑器实例使用独立的模型 URI
 */
function createModelId() {
  modelSequence += 1

  return `${Date.now().toString(36)}-${modelSequence}`
}
