'use client'

import React from 'react'

import { isTauriRuntime } from '@/utils/tauri'

/**
 * 空闲时预热编辑器
 *
 * Monaco 初始化要加载大量模块、注入样式并注册主题，提前做完首次打开脚本页就不会闪。
 */
export function PreloadEditor() {
  React.useEffect(() => {
    if (!isTauriRuntime()) return

    const preload = () => {
      void import('@/components/monaco-vscode/init')
        .then(({ initMonacoVscode }) => initMonacoVscode())
        .catch(error => console.error('[monaco] 预加载失败', error))
    }

    // 不支持空闲回调的环境退化成延迟执行
    if (typeof window.requestIdleCallback !== 'function') {
      const timer = window.setTimeout(preload, 1000)

      return () => {
        window.clearTimeout(timer)
      }
    }

    const id = window.requestIdleCallback(preload, { timeout: 3000 })

    return () => {
      window.cancelIdleCallback(id)
    }
  }, [])

  return null
}
