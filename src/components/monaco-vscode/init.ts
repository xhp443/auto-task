import type * as MonacoEditorApi from 'monaco-editor'

import { lazyAsync } from '@/utils/lazy'

export type MonacoVscode = typeof MonacoEditorApi

export interface MonacoVscodeApi {
  /**
   * 创建登记在 VSCode 模型服务里的模型引用。
   *
   * 直接用 `monaco.editor.createModel` 建的是独立模型，vscode 服务不认，
   * 点击编辑器时会被回收导致整个编辑器消失。
   */
  createModelReference: typeof import('@codingame/monaco-vscode-api/monaco').createModelReference
  monaco: MonacoVscode
}

/**
 * 初始化 monaco-vscode-api，全应用只允许执行一次
 */
export const initMonacoVscode = lazyAsync(async (): Promise<MonacoVscodeApi> => {
  // 语言包必须在任何 VSCode/monaco 模块求值之前加载
  await import('@codingame/monaco-vscode-language-pack-zh-hans')

  const [{ MonacoVscodeApiWrapper }, monaco, { createModelReference }] = await Promise.all([
    import('monaco-languageclient/vscodeApiWrapper'),
    import('monaco-editor'),
    import('@codingame/monaco-vscode-api/monaco')
  ])

  const environment = globalThis as { MonacoEnvironment?: { getWorker?: (moduleId: string, label: string) => Worker } }
  environment.MonacoEnvironment = {
    getWorker: (_moduleId: string, label: string) =>
      label === 'TextMateWorker'
        ? new Worker(new URL('./worker/textmate.worker.ts', import.meta.url), { type: 'module' })
        : new Worker(new URL('./worker/editor.worker.ts', import.meta.url), { type: 'module' })
  }

  const { registerTauriFileSystem } = await import('./tauri-file-system')
  registerTauriFileSystem()

  const json = await import('./settings.json').then<string>(mod => JSON.stringify(mod.default))
  const wrapper = new MonacoVscodeApiWrapper({
    // extended 模式启用 TextMate + 主题服务，才能使用 dark-plus 等 VSCode 主题
    $type: 'extended',
    advanced: { enforceSemanticHighlighting: true },
    userConfiguration: { json },
    viewsConfig: { $type: 'EditorService' }
  })
  await wrapper.start({ caller: 'monaco-editor' })

  // 主题清单由主题扩展提供，等它注册完再往下走，应用主题时才能按 id 找到对应主题
  try {
    const { whenReady: whenThemesReady } = await import('@codingame/monaco-vscode-theme-defaults-default-extension')
    await whenThemesReady()
  } catch (error) {
    console.error('[monaco] 主题扩展加载失败', error)
  }

  // extended 模式的高亮来自 TextMate 语法，需要显式加载对应语言的扩展
  const { whenReady } = await import('@codingame/monaco-vscode-python-default-extension')
  await whenReady()

  return {
    createModelReference,
    monaco
  }
})
