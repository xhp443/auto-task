import type { CompletionItem, CompletionList, Position, TextDocument } from 'vscode'
import type { CompletionMiddleware } from 'vscode-languageclient'

import { readTextFile } from '@/utils/invoke'

import { getProjectRoot } from './project-root'

/** `from <模块> import ...`，只处理绝对导入 */
const FROM_IMPORT = /^\s*from\s+([A-Za-z_]\w*(?:\.\w+)*)\s+import\b/

/** 模块顶层的 `__all__ = [...]` / `__all__: list[str] = (...)` */
const ALL_LIST = /^[ \t]*__all__[^=\n]*=[ \t]*(?:\[([\s\S]*?)]|\(([\s\S]*?)\))/m

/**
 * 限制 `from <模块> import ` 的补全项
 *
 * pyright 会把包内所有子模块都当成公开符号列出来， 与 `__init__.py` 的 `__all__` 无关。
 *
 * 这里按 `__all__` 过滤，让补全只出现真正的公开 API。\
 * 找不到 `__all__` 时原样返回，标准库与第三方包不受影响。
 */
export const completionMiddleware: CompletionMiddleware = {
  provideCompletionItem: async (document, position, context, token, next) => {
    const result = await next(document, position, context, token)

    if (!result) return result

    try {
      const allowed = await resolveExports(importTarget(document, position))

      return allowed ? filterCompletionItems(result, allowed) : result
    } catch {
      // 补全只是锦上添花，过滤失败时不要影响正常的补全
      return result
    }
  }
}

/**
 * 只保留 `__all__` 里的名字
 */
function filterCompletionItems(result: CompletionItem[] | CompletionList, allowed: readonly string[]) {
  const names = new Set(allowed)
  const keep = (item: CompletionItem) => names.has(labelOf(item))

  return Array.isArray(result) ? result.filter(keep) : { ...result, items: result.items.filter(keep) }
}

function importTarget(document: TextDocument, position: Position) {
  const line = document.lineAt(position.line).text.slice(0, position.character)

  return FROM_IMPORT.exec(line)?.[1] ?? null
}

function labelOf(item: CompletionItem) {
  return typeof item.label === 'string' ? item.label : item.label.label
}

/**
 * 模块在脚本根目录下的候选文件
 */
function moduleCandidates(root: string, module: string) {
  const base = `${root.replace(/\\/g, '/')}/${module.replace(/\./g, '/')}`

  return [`${base}/__init__.py`, `${base}.py`]
}

/**
 * 解析模块文件里的 `__all__`
 *
 * 静态解析，不执行模块；没有 `__all__` 返回 `null`。
 */
function parseExports(source: string) {
  const block = ALL_LIST.exec(source)

  if (!block) return null

  const names = [...(block[1] ?? block[2] ?? '').matchAll(/['"]([^'"]+)['"]/g)].map(match => match[1])

  return names.length > 0 ? names : null
}

async function resolveExports(module: null | string) {
  if (!module) return null

  const root = await getProjectRoot()

  for (const path of moduleCandidates(root, module)) {
    const source = await readTextFile(path)
    const names = source ? parseExports(source) : null

    if (names) return names
  }

  return null
}
