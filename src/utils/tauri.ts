import { openUrl } from '@tauri-apps/plugin-opener'

/**
 * 判断当前运行环境是否为 Tauri
 */
export function isTauriRuntime() {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/**
 * 用系统默认浏览器打开链接
 *
 * Tauri 的 WebView 里直接点 `<a>` 会在应用内部跳转，须交给系统处理；浏览器预览时退回新标签页。
 */
export async function openExternal(url: string) {
  if (!isTauriRuntime()) {
    window.open(url, '_blank', 'noopener,noreferrer')
    return
  }

  await openUrl(url)
}
